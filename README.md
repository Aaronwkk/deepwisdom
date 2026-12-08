# Atoms Studio

基于 Next.js、TypeScript 和 PostgreSQL 的应用生成工作台。架构和验收安排见项目文档。 [架构设计](./Atoms%20可扩展架构设计.md) · [开发计划](./Atoms%20Editor%20首版开发计划.md)

## 本地启动

使用 Node.js 22.13 及以上版本、PostgreSQL 18 和 pgvector。可用 Docker Compose 启动项目数据库，也可连接已安装 pgvector 的 PostgreSQL 实例。

```sh
npm install
docker compose up -d database
cp .env.example .env.local
```

在 `.env.local` 配置 `DATABASE_URL`。使用 Compose 时填写 `postgresql://atoms:atoms-local@127.0.0.1:55432/atoms_editor`。用下方命令生成随机值并填写 `PREVIEW_SECRET`，Next.js、worker 和预览进程需使用同一个值。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npm run db:migrate
npm run db:seed
```

在三个终端分别运行预览服务、worker 和工作台。

```sh
npm run preview
```

```sh
npm run worker
```

```sh
npm run dev
```

打开 http://127.0.0.1:3000，填写项目名称并创建项目。在左侧提交需求后，LangGraph 调用生成和审查两个角色，验证成功才更新预览。刷新或重新打开项目时从 PostgreSQL 读取成功版本及任务历史。

在 `.env.local` 设置兼容 OpenAI 的 `MODEL_BASE_URL`、`MODEL_NAME` 和 `MODEL_API_KEY`。DeepSeek 使用官方地址 `https://api.deepseek.com`，本地联调采用 `deepseek-flash`。模型调用只发生在 worker，密钥留在环境文件中。

## 当前验证入口

```sh
npm run typecheck
npm test
npm run build
npm run test:smoke
npm run test:runs
```

数据库迁移用事务与 advisory lock 串行执行，重复运行会跳过已应用的文件。模板与 Skill 种子也支持重复运行。已发布目录版本由数据库触发器保护，修改时创建新版本。

浏览器验收需要已启动工作台和预览服务，并安装 Playwright Chromium。也可通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定本机 Chrome 路径。

2026-12-08 已通过第一里程碑验收，使用 PostgreSQL 18.7 和 pgvector 0.8.7 实测迁移重复执行、模板种子、向量距离运算和项目版本持久化。5 项扩展与预览边界测试、类型检查、生产构建通过。浏览器验收覆盖创建项目、新增筛选、刷新恢复、源码查看、预览签名拒绝和移动端宽度。

预览产物存于 `ARTIFACT_DIR`，URL 包含限定产物和有效期的签名。预览服务独立于工作台，iframe 使用 `sandbox="allow-scripts allow-forms"`。本地预览监听 127.0.0.1，部署时需通过独立预览域名代理。数据库和产物目录都需要持久保存。

## 扩展入口

- `src/core/contracts.ts` 定义模板、Skill、角色、工作流和运行器的输入输出。
- `src/core/extensions.ts` 注册可执行实现，`src/skills/router.ts` 按技术栈、任务与角色匹配版本。
- `migrations/` 保存数据库迁移，`scripts/seed.ts` 发布内置模板与 Skill。

第二里程碑已通过真实 DeepSeek 验证，生成和独立审查后交付新标题，浏览器确认原有新增岗位功能可用。任务验收覆盖并发请求去重、同 ID 不同请求冲突、失败候选保护、事件回放、成功重试和旧基线拒绝。管理页、React 运行器、Monaco 编辑及点选修改继续按计划实现。
