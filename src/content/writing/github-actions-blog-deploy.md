---
title: 如何使用 GitHub Actions 自动部署博客
description: 以潮线小屋的真实工作流为例，讲解 Astro 静态博客如何通过 GitHub Actions 实现提交即自动构建与发布。
date: "2026-12-24"
updated: "2026-12-25"
category: frontend
tags:
  - GitHub Actions
  - Astro
  - CI/CD
  - 博客
---

写完一篇博客，如果每次都要在本地手动 `npm run build`、切分支、拷贝 `dist` 目录再推上去，用不了几次就会懒得更新。

把构建和发布交给 GitHub Actions 之后，整个发文流程会缩短成一句：`git push origin main`。等上几十秒，新文章就会安静地出现在线上站点里。

下面结合我这个博客仓库正在运行的 `.github/workflows/deploy.yml`，把从仓库配置到工作流编写的完整步骤梳理一遍。

## 第一步：让构建配置兼容不同部署路径

在写工作流之前，先看一个最容易踩坑的地方：GitHub Pages 有两种站点地址。

- **用户主页站点**：仓库名叫 `<username>.github.io`，访问地址是 `https://<username>.github.io/`，根路径为 `/`。
- **项目子路径站点**：仓库名叫 `my-blog`，访问地址是 `https://<username>.github.io/my-blog/`，根路径为 `/my-blog/`。

如果把 `base` 写死，换个仓库名或者 Fork 预览时，所有 CSS、图片和文章链接都会 404。在 `astro.config.mjs` 里，可以直接读取 GitHub Actions 自动注入的环境变量 `GITHUB_REPOSITORY` 来动态推导：

```js
import { defineConfig } from 'astro/config'

const [owner, repository] = (process.env.GITHUB_REPOSITORY ?? '').split('/')
const isUserSite = repository?.toLowerCase() === `${owner}.github.io`.toLowerCase()

export default defineConfig({
  site: owner ? `https://${owner}.github.io` : undefined,
  base: repository && !isUserSite ? `/${repository}` : '/',
  output: 'static',
  trailingSlash: 'always',
})
```

这样本地开发时 `GITHUB_REPOSITORY` 为空，默认走 `/`；放到 Actions 里无论是用户站点还是项目站点，都能自动算出正确的 `site` 和 `base`。

## 第二步：编写 GitHub Actions 部署工作流

在仓库根目录新建 `.github/workflows/deploy.yml`。推荐使用 GitHub 官方的 Pages Artifact 部署方式（`upload-pages-artifact` + `deploy-pages`），不需要往仓库里塞一堆构建产物提交记录，权限控制也更精细：

```yaml
name: Deploy blog to GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: github-pages
  cancel-in-progress: false

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Check out source
        uses: actions/checkout@v4

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm

      - name: Install dependencies
        run: npm ci

      - name: Build static site
        run: npm run build

      - name: Disable Jekyll processing
        run: touch dist/.nojekyll

      - name: Upload Pages artifact
        uses: actions/upload-pages-artifact@v3
        with:
          path: dist

  deploy:
    needs: build
    runs-on: ubuntu-latest
    permissions:
      pages: write
      id-token: write
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - name: Deploy to GitHub Pages
        id: deployment
        uses: actions/deploy-pages@v4
```

这份配置里藏着几个很实用的工程细节：

- **`workflow_dispatch`**：除了监听 `main` 分支推送，还保留了手动触发入口，偶尔想在网页上重新构建一次非常方便。
- **`concurrency` 与 `cancel-in-progress: false`**：连续推送两次时，不强行中断正在进行的线上发布，而是排队顺序部署，避免产物覆盖到一半失败。
- **`npm ci` + `cache: npm`**：相比 `npm install`，`npm ci` 严格按照 `package-lock.json` 还原依赖，速度更快且可复现；配上内置缓存后，二次构建通常只需 30 秒左右。
- **`touch dist/.nojekyll`**：GitHub Pages 默认会用 Jekyll 处理站点，可能会忽略下划线开头的目录（例如 Astro 构建出的 `_astro/` 资源目录）。放一个空的 `.nojekyll` 文件就能彻底避开这个问题。
- **最小权限原则**：顶层只给 `contents: read`，只在 `deploy` job 上按需授予 `pages: write` 和 `id-token: write`。

## 第三步：在仓库开启 GitHub Pages

代码推送上去之后，只需要在 GitHub 仓库页面做一次一次性设置：

1. 打开仓库的 **Settings → Pages**。
2. 在 **Build and deployment → Source** 下拉框中，选择 **GitHub Actions**（而不是传统的 Deploy from a branch）。
3. 切到 **Actions** 标签页，等待 `build` 和 `deploy` 两个节点都变成绿色对勾，点击 `deploy` 下方输出的站点 URL 即可访问。

如果你的博客需要同时保留一份 `gh-pages` 分支做镜像或备份，也可以像我现在的仓库一样，在 `build` 阶段顺手加一步 `peaceiris/actions-gh-pages@v4` 发布到 `gh-pages` 分支；如果只用官方 Pages，保持上面精简的两段式就已经足够。

## 常见部署问题排查

| 现象 | 常见原因 | 解决办法 |
| --- | --- | --- |
| 页面打开样式全丢、JS 404 | 缺少 `.nojekyll` 导致 `_astro/` 被忽略，或 `base` 路径不对 | 确认 `dist/.nojekyll` 已生成，检查 `astro.config.mjs` 的 `base` |
| `deploy` 步骤报权限不足 | Pages Source 未切到 GitHub Actions，或缺少 `id-token: write` | 检查仓库 Settings → Pages 与 workflow 的 `permissions` 字段 |
| `npm ci` 失败 | 本地改了 `package.json` 但没提交同步更新的 `package-lock.json` | 本地执行 `npm install` 后一并提交锁文件 |
| 推送后页面还是旧内容 | 浏览器强缓存或 CDN 尚未刷新 | 强制刷新（`Ctrl + Shift + R`），确认 Actions 任务已跑完 |

自动化部署最大的价值，不只是省下几条命令，而是把「发布」变成一件没有心理负担的小事。写完一段话、改好一个样式，推送上去就能看到海边小屋亮起新的灯。
