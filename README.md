# Atoms Studio

通过静态网页体验待办清单生成、元素点选、Monaco 源码编辑、预览和版本历史。项目、草稿、任务记录、Skills 和模板保存在当前浏览器的 `localStorage`。

[笔试作业说明](./docs/delivery/interview-submission.md)

## 运行与部署

使用 Node.js 22.13 或更高版本构建。

```sh
npm ci
npm run build
python3 -m http.server 8080 --bind 127.0.0.1 --directory out
```

打开 [http://127.0.0.1:8080](http://127.0.0.1:8080)，点击「试用待办清单示例」，再点击「开始构建」。在预览中可添加、完成和筛选任务。可以继续发送 `把标题改为「本周计划」`，也可以在 Code 页直接编辑文件。

部署时把 `out/` 的内容发布到静态站点根目录。静态托管需要支持目录下的 `index.html`。数据库、环境文件、登录服务、后台 worker 和预览服务器均已从启动流程移除。日常开发可用 `npm run dev`。

同一浏览器、同一站点地址可以重新打开保存的项目。切换浏览器或清除站点数据后，工作空间会从空白开始。原 PostgreSQL 项目的迁移需要单独处理。页面关闭时，正在运行的任务会中断，重新打开项目后可重试。

### GitHub Pages

在仓库的 **Settings → Pages → Build and deployment → Source** 中选择 **GitHub Actions**。推送到 `main` 后，GitHub Actions 会按 Pages 提供的站点路径构建并发布 `out/`。也可以在 **Actions → Deploy GitHub Pages** 手动运行。部署完成后，Actions 的部署记录会显示实际网址。 [部署工作流](./.github/workflows/pages.yml)

## 可选模型

在「个人空间 → 模型与令牌」填写自己的 DeepSeek 令牌后，可以尝试真实 Agent 生成。模型名保存在浏览器，令牌保存在当前标签页的 `sessionStorage`。浏览器直接请求 DeepSeek，模型服务需要允许站点发起跨域请求。清除令牌可恢复本地演示。

「个人空间 → 本地目录」可以维护当前浏览器的 Skills 和模板，并发布或恢复版本。生成的应用在隔离的 iframe 中运行，示例待办项使用预览页面内存，编辑器项目及版本另行保存在工作空间。

## 验证

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium
```

保持静态服务器运行后执行 `npm run test:smoke`。可传入其他本机测试地址，例如 `npm run test:smoke -- http://127.0.0.1:8090`。验收覆盖创建、待办交互、点选修改、草稿保存与应用、历史版本、刷新恢复及删除。

[项目历史文档](./docs/README.md)
