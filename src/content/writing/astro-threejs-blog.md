---
title: 从零搭建 Astro + Three.js 沉浸式个人博客
description: 复盘潮线小屋的搭建过程：如何让 Astro 静态站与 Three.js 3D 场景各司其职，同时保留清爽的阅读体验。
date: "2026-12-06"
updated: "2026-12-25"
category: frontend
tags:
  - Astro
  - Three.js
  - 博客
  - 交互设计
---

大多数个人博客长得都很像：顶部导航、文章列表、侧边栏标签。我想试着换一种开场方式——打开首页时，先看到一间摆在海边的 3D 冲浪小屋，而不是一屏密密麻麻的文字。但同时，点开文章之后，它又必须退回到一张安静的纸上，让人专心把字读完。

这篇文章记录潮线小屋从技术选型到落地的关键决策，给同样想做「3D 入口 + 静态内容」博客的朋友一份参考。

## 为什么是 Astro + Three.js

这类个人站有一个很明确的边界：**首页重交互，文章页重内容**。

如果整站都用 SPA 框架来写，文章页也要跟着背上运行时开销；反过来如果只用纯静态模板，首页的 3D 场景又很难优雅地组织代码。Astro 刚好卡在中间：

- **默认零客户端 JS**：文章页、项目页、关于页构建出来都是干净的静态 HTML 和 CSS，首屏极轻。
- **Content Collections 类型安全**：Markdown 的 frontmatter 通过 Zod 校验，写错日期或分类在构建期就会报错。
- **按需挂载脚本**：只在首页通过 `<script>` 引入 `three`，不会污染其他页面的体积。

整个项目的核心依赖其实只有 `astro` 和 `three` 两个运行时包，没有引入额外的 UI 组件库或状态管理框架。

## 场景搭建：用程序化几何体替代重型模型

一开始我也想过在 Blender 里把整间小屋精细建模再导出 `.glb`，但很快放弃了这个念头：一张 4K 贴图加上复杂网格动辄十几 MB，用户在首页还没看到海，就已经在等进度条了。

最后采用了折中方案：**只有小屋里的角色使用轻量 `.glb` 模型（并提前 `rel="preload"`），房间、木地板、沙地、冲浪板和海面全部用 Three.js 基础几何体拼装**。

为了让基础几何体看起来不那么「塑料」，主要做了三件事：

1. **复用材质实例**：按颜色和材质类型缓存在 `Map` 里，避免几十个木板各自创建一份 `MeshStandardMaterial`。
2. **用 Canvas 动态生成微纹理**：画一张 128×128 的木纹凹凸贴图作为 `bumpMap`，零网络请求就能让木地板和窗框有细腻的起伏。
3. **手绘接触阴影（Contact Shadow）**：实时阴影容易出现锯齿和性能抖动，在物件底部放一张径向渐变的半透明贴片，能让物件稳稳「落」在地面上。

```ts
const materials = new Map<string, THREE.MeshStandardMaterial>()

function solid(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  color: number,
  [x, y, z]: [number, number, number],
  wood = false,
) {
  const key = `${color}:${wood ? 'w' : 's'}`
  let material = materials.get(key)
  if (!material) {
    material = new THREE.MeshStandardMaterial({
      color,
      roughness: wood ? 0.78 : 0.86,
      metalness: wood ? 0.02 : 0,
      flatShading: true,
      bumpMap: wood ? getWoodBumpTexture() : null,
      bumpScale: wood ? 0.018 : 0,
    })
    materials.set(key, material)
  }
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}
```

## 3D 场景与 DOM 的衔接：热点投影与双入口设计

只让用户旋转镜头还不够，小屋里的物件得能「点进去」。这里有两个很容易踩坑的地方：

### 1. 3D 坐标到屏幕热点的实时投影

如果把文字标签做成 3D 贴图，缩放时会糊，也不利于无障碍访问。更好的做法是保留真实的 HTML `<button>`，在每一帧渲染时把物件的 3D 锚点投影到屏幕坐标：

```ts
const projected = anchor.clone().project(camera)
const x = (projected.x * 0.5 + 0.5) * width
const y = (-projected.y * 0.5 + 0.5) * height
spot.style.transform = `translate3d(${x}px, ${y}px, 0)`
```

这样既能响应键盘焦点和屏幕阅读器，又能直接复用 CSS 的悬停动效和主题变量；同时鼠标悬停在 3D 模型上时，通过 `Raycaster` 高亮对应的 DOM 按钮，形成双向反馈。

### 2. 弹窗预览与独立 URL 并存

在首页点击「文章」或「项目」时，如果直接整页跳转，刚加载好的 WebGL 上下文和镜头角度就会销毁，返回首页又得重新初始化。

因此我在布局层放了一个原生 `<dialog id="site-panel">`：

- 在首页点击热点或导航，直接在弹窗里打开对应视图，后台 3D 场景保持原位（并用 `main.inert = true` 锁定背景交互，避免焦点穿透）。
- 同时为每篇文章和每个项目保留独立的静态路由（如 `/writing/[id]/`），搜索引擎收录和直接分享链接都能直达正文。

## 昼夜主题与无闪烁初始化

海边小屋很适合做昼夜切换：白天是浅蓝海面配暖黄沙地，夜晚则切到深海蓝和暖黄灯光。为了让刷新页面时不闪白屏，需要在 `<head>` 中放一段极短的同步内联脚本，在首次绘制前就写好 `data-theme`：

```html
<script is:inline>
  (() => {
    const saved = localStorage.getItem('tideline-theme')
    const hour = new Date().getHours()
    const theme = saved === 'dark' || saved === 'light'
      ? saved
      : (hour < 8 || hour >= 18 ? 'dark' : 'light')
    document.documentElement.dataset.theme = theme
  })()
</script>
```

CSS 侧全部走语义化变量（`--paper`、`--surface`、`--ink`、`--teal`），Three.js 侧监听主题切换事件平滑过渡光源强度与背景色，视觉上就能融为一体。

## 几点实战心得

- **控制 3D 场景的克制感**：帧率稳定、加载快，比堆满后期特效重要得多。开启 `Math.min(window.devicePixelRatio, 2)` 上限，能省下大量移动端 GPU 算力。
- **不要为了炫技牺牲阅读**：3D 负责「留住第一眼的记忆」，一旦进入正文，排版、目录、代码复制和清晰的留白才是主角。
- **做好降级与移动端适配**：触屏端把交互提示切为「单指拖动 · 双指缩放」，导航栏沉底方便拇指操作，体验会自然很多。

如果你也在规划自己的个人站，不妨先挑一个能代表你的小场景，把骨架搭起来，剩下的细节可以像涨潮一样，慢慢填满。
