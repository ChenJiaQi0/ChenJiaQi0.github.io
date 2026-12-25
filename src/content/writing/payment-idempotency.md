---
title: 第三方支付对接中的幂等性设计
description: 结合易宝支付与银行通道的实战经验，拆解下单防重、异步回调去重、提现安全与定时对账的完整幂等方案。
date: "2026-12-12"
updated: "2026-12-25"
category: backend
tags:
  - 支付
  - 幂等性
  - Spring Boot
  - Redis
  - MySQL
---

做业务系统时，最怕两件事：一是用户钱扣了，订单却还是「待支付」；二是同一笔通知来了两次，系统给零工发了双份工资。

在之前负责「漳州就业 1580」对接易宝支付（涵盖小微商户入驻、雇主付款、零工提现）以及「金盾物业」对接兴业银行缴费的过程中，第三方支付几乎所有棘手的线上问题，追根溯源都绕不开**幂等性**。

网络会超时，用户会连点，支付通道的回调一定会重试。设计支付链路时，默认假设应该是：**任何接口都会被重复调用，且可能并发到达**。

## 支付链路中哪些环节必须做幂等

先把整条链路拆开看，不同环节面对的重复风险并不一样：

| 业务环节 | 常见触发原因 | 若无幂等保护的后果 |
| --- | --- | --- |
| 发起支付（统一下单） | 用户弱网连点、前端超时重试 | 生成多笔支付单，导致用户重复付款 |
| 支付结果回调（Notify） | 渠道未收到 `SUCCESS` 响应，按梯度重推 | 重复加账、重复发券、重复推送下游状态 |
| 提现 / 代付申请 | 定时任务重跑、并发点击提现 | 资金重复出款，造成直接资损 |
| 退款申请 | 运营重复操作、网关超时 | 重复发起退款或账务冲正错乱 |

真正稳妥的做法，不是靠某一层「防一下」，而是按 **入口防重 → 数据库兜底 → 状态机约束 → 对账修复** 四层逐级收口。

## 第一层：下单防重与外部单号映射

用户点击「立即支付」时，前端置灰按钮只是体验优化，绝不能当成防重手段。

在服务端，核心原则是**用业务订单号约束支付流水**：

1. **短时并发拦截**：以 `pay:lock:{orderNo}` 为 Key 加 Redis 分布式锁（如 Redisson `tryLock`），拦截毫秒级的连点并发。
2. **复用有效预支付单**：如果该业务订单已经存在一笔未过期的 `PAYING` 支付单，直接把已生成的支付参数（如小程序 `prepay` 凭证）原样返回，不再向第三方重复下单。
3. **唯一索引兜底**：如果业务允许失败后重新拉起，则用 `out_trade_no`（商户支付流水号）作为传给渠道的幂等键，同时在表上对 `(order_no, pay_status)` 或活跃支付单做约束，保证同一业务单不会同时存在两笔有效支付单。

```sql
CREATE TABLE pay_transaction (
  id BIGINT PRIMARY KEY,
  order_no VARCHAR(64) NOT NULL COMMENT '业务订单号',
  out_trade_no VARCHAR(64) NOT NULL COMMENT '商户支付流水号',
  channel_trade_no VARCHAR(64) DEFAULT NULL COMMENT '第三方渠道流水号',
  amount BIGINT NOT NULL COMMENT '金额（分）',
  status VARCHAR(20) NOT NULL COMMENT 'INIT / PAYING / SUCCESS / CLOSED',
  version INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY uk_out_trade_no (out_trade_no),
  KEY idx_order_no (order_no)
);
```

## 第二层：异步回调的幂等与并发控制

支付渠道的异步通知（Webhook / Notify）是最容易出并发问题的场景。哪怕你把接口写得很快，渠道侧也可能因为网络抖动同时发出两条一模一样的回调。

处理回调的标准动作应该是：

1. **验签与金额校验**：先验证渠道签名，再核对回调里的金额、商户号是否与本地 `pay_transaction` 一致，防止伪造或篡改。
2. **乐观锁 + 状态机条件更新**：不要先 `select` 判断不是 `SUCCESS` 再 `update`，在并发下两次查询都会读到 `PAYING`。应该直接用带前置状态的原子 `UPDATE`：

```java
@Transactional(rollbackFor = Exception.class)
public void handlePayNotify(PayNotifyPayload payload) {
    // 1. 校验签名与订单金额（略）
    PayTransaction tx = payTxMapper.selectByOutTradeNo(payload.getOutTradeNo());
    if (tx == null) {
        throw new IllegalStateException("未知支付流水: " + payload.getOutTradeNo());
    }
    if (!tx.getAmount().equals(payload.getAmount())) {
        throw new IllegalStateException("回调金额不匹配");
    }

    // 2. 原子状态流转：只有 INIT / PAYING 允许流转为 SUCCESS
    int updated = payTxMapper.markSuccessIfPending(
            tx.getOutTradeNo(),
            payload.getChannelTradeNo(),
            payload.getPaidAt()
    );
    if (updated == 0) {
        // 说明已被其他线程处理过，直接幂等返回成功
        return;
    }

    // 3. 在同一事务内驱动业务单状态与账务流水
    orderService.markOrderPaid(tx.getOrderNo(), tx.getOutTradeNo());
}
```

对应的 SQL 非常简洁，但它是整个幂等体系里最硬的一道防线：

```sql
UPDATE pay_transaction
SET status = 'SUCCESS',
    channel_trade_no = #{channelTradeNo},
    paid_at = #{paidAt},
    version = version + 1,
    updated_at = NOW()
WHERE out_trade_no = #{outTradeNo}
  AND status IN ('INIT', 'PAYING');
```

只要 `updated == 0`，就意味着这笔回调是重复通知，直接向支付渠道返回 `SUCCESS` 即可，既不会重复驱动业务，也不会让渠道继续无意义重试。

## 第三层：提现与出款类接口的特殊处理

收款重复了大不了原路退回，但**提现和代付一旦重复出款，追回成本极高**。在零工平台的提现场景里，我总结了三条铁律：

1. **先落库冻结，再调外部接口**：在本地事务内先创建提现单（状态为 `PROCESSING`）并冻结钱包可用余额，事务提交成功后再调用易宝代付接口。如果本地落库失败，根本不会发出外部请求。
2. **固定幂等请求号**：把提现单的 `withdraw_no` 作为第三方接口的 `requestNo` 传过去。哪怕调用超时需要重试，只要 `requestNo` 不变，支付渠道侧也会按同一笔出款处理。
3. **超时绝不直接判失败**：调用渠道接口出现 `SocketTimeoutException` 时，这笔钱可能已经打出去了。此时提现单必须停留在 `PROCESSING`（未知态），交由异步查单任务确认最终结果后，才能决定是核销冻结余额，还是解冻退回。

> 记住一句话：**网络超时不是失败，而是状态未知**。把超时当失败立刻解冻余额，是支付系统最经典的资损漏洞之一。

## 第四层：主动查单与日终对账兜底

即便前面三层都做得很严密，依然可能出现极端情况：回调丢了、服务发布时刚好重启、或者用户关掉页面没触发前端回跳。

因此生产环境一定要配两套补偿机制：

- **近实时主动查单**：对超过 2 分钟仍处于 `PAYING` 或 `PROCESSING` 的单据，由定时任务按阶梯间隔（2m / 5m / 15m / 30m）主动调渠道查单接口，把结果喂给同一套幂等回调逻辑处理。
- **T+1 日终对账**：每天拉取支付渠道的对账单文件，与本地成功流水逐笔比对金额与状态，发现「渠道有、本地无」或「金额不一致」立即落入异常差异表并告警，由人工核查处理。

## 小结

好的支付幂等设计，不是写一堆复杂的锁把系统拖慢，而是把**唯一业务键、原子状态机更新、超时未知态处理和定时对账**串成一条闭环。

代码跑在顺风局时看不出差别，但只要某天遇上一次运营商抖动或渠道回调风暴，这些提前埋好的防线就能让你睡个安稳觉。
