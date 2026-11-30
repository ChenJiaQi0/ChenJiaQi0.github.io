# ChenJiaQi Blog

基于 Astro 和 Three.js 的个人博客。

- 源码仓库：https://github.com/ChenJiaQi0/blog
- 部署成功后的访问地址：https://chenjiaqi0.github.io/blog/

## 分支

- `main`：源码、文章、素材和自动部署配置。日常修改提交到此分支。
- `gh-pages`：GitHub Actions 自动生成的静态网页。请勿直接编辑，每次部署会更新。

## 本地开发

使用 Node.js 22：

```sh
npm ci
npm run dev
```

开发地址为 http://localhost:3000。

```sh
npm run build
npm run preview
```

## GitHub Pages

仓库的 **Settings → Pages → Build and deployment → Source** 设为 **GitHub Actions**。
推送到 `main` 后，工作流会构建博客、更新 `gh-pages` 分支，并将同一份构建结果发布到 GitHub Pages。
在仓库 **Actions** 页面可查看部署状态，也可以手动运行部署工作流。

默认访问地址为 `https://<用户名>.github.io/<仓库名>/`。
如果仓库名为 `<用户名>.github.io`，访问地址为 `https://<用户名>.github.io/`。
构建配置会使用 GitHub Actions 的 `GITHUB_REPOSITORY` 自动设置路径，支持项目子目录中的页面、图片和 3D 模型。

新增文章放到 `src/content/writing/`，项目介绍放到 `src/content/projects/`，修改后提交并推送：

```sh
git add .
git commit -m "Update blog"
git push origin main
```
