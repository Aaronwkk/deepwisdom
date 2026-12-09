# Atoms Studio

用户描述要构建或修改的应用，协调 Agent 规划任务，工程 Agent 操作项目工具并观察执行结果，审查 Agent 核对改动。构建与浏览器验证通过后交付成功版本。工作台提供对话、工具活动、Preview、工程文件树、搜索、多文件 Monaco 编辑与元素点选。 [当前开发目标](./docs/product/agent-framework-goals.md) · [竞品用户场景](./docs/product/atoms-competitive-analysis.md)

## 项目文档

[文档目录](./docs/README.md)汇总产品目标、架构实现、首版计划和验收材料。

## 本地启动

使用 Node.js 22.13 及以上版本、PostgreSQL 18 和 pgvector。可通过 Compose 启动数据库，也可连接已安装 pgvector 的 PostgreSQL 实例。

```sh
npm install
docker compose up -d database
cp .env.example .env.local
```

在 `.env.local` 配置数据库和模型。Compose 对应的连接串为 `postgresql://atoms:atoms-local@127.0.0.1:55432/atoms_editor`。DeepSeek 官方地址为 `https://api.deepseek.com`，当前联调模型为 `deepseek-flash`。密钥填写到 `MODEL_API_KEY`。

分别生成随机值填写 `PREVIEW_SECRET` 和 `AUTH_SECRET`。Next.js、worker 与预览服务使用同一个环境文件。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npm run db:migrate
npm run db:seed
```

在三个终端分别执行下列命令。打开 http://127.0.0.1:3000 后，直接输入需求并开始构建。

```sh
npm run preview
```

```sh
npm run worker
```

```sh
npm run dev
```

浏览器验证需要 Playwright Chromium，可执行 `npx playwright install chromium` 安装。也可用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定本机 Chrome。配置发生变化后重启 worker 和预览服务。

本机开发数据库使用仓库内 `.data/postgres`，监听 127.0.0.1:55432。停止后可用已安装的 PostgreSQL 18 启动该目录，再运行三个应用进程。

## Agent 执行与扩展

从聊天提交到预览交付的流程图和源码索引见 [Agent 工作流实现](./docs/architecture/agent-workflow.md)。

新项目首次生成默认走 `web-app-design@1`，协调角色规划后由设计角色提供页面结构和移动端约束。已有版本上的续改默认走 `web-app@2`。提交生成任务时也可以用 `workflow: "design"` 或 `workflow: "followup"` 显式选择，实际执行的版本可在任务快照中查看。

- `src/agent/roles.ts` 定义示例协调、工程与审查角色，`src/agent/graph.ts` 用 LangGraph 编排角色交接、验证、修复和提交。
- 工作流的 `preparation` 列表可接入设计、架构等角色，结构化产出传入后续角色上下文。角色可配置独立模型和密钥环境变量名称，默认共用本地模型配置。
- `src/agent/harness.ts` 驱动“调用模型、执行工具、回传结果、继续决策”的循环。角色通过工具白名单和执行预算接入。
- `src/agent/tools.ts` 注册带输入 schema 的项目工具，包括文件读写、进度更新、构建、浏览器观察和交付。浏览器工具可填表、点击、筛选与检查文本。修改源码后，交付工具要求重新验证。
- `src/skills/router.ts` 按项目技术栈、任务和角色加载 Skill。任务保存选定的版本，执行中的任务沿用其快照。
- `src/core/extensions.ts` 注册项目运行器与角色实现。初始化配置提供通用工程骨架，工程 Agent 可以在允许的项目目录创建组件。
- `src/runs/` 和 PostgreSQL 保存任务与工具事件。SSE 支持回放，页面关闭后 worker 继续运行，交付版本在事务中更新。

当前内置原生网页与受限 React + Vite 运行环境。React 使用固定依赖，源码位于 `src`，构建进程读取项目候选文件，编译成功后在独立预览源验证。应用运行状态按当前生成代码管理，演示场景采用内存状态。

## 管理与存储

在 `.env.local` 设置 `SUPER_ADMIN_USER_ID` 和 `SUPER_ADMIN_PASSWORD`，通过 `/login` 登录。服务端以已验证会话匹配固定管理员 ID，超级管理员可访问 `/admin` 维护 Skills 和技术栈初始化配置的草稿、发布版本与启用状态。发布版本不可变，恢复通过切换发布指针完成。

PostgreSQL 保存项目、源码版本、手工草稿、任务、执行快照和事件。pgvector 已启用，语义检索按具体 Agent 场景接入。预览产物位于 `ARTIFACT_DIR`，URL 限定产物及有效期。预览服务监听 127.0.0.1，部署时需通过独立预览域名代理。数据库与产物目录需持久保存。

## 验证

基础检查和本地服务验收可分别运行。

```sh
npm run typecheck
npm test
npm run build
npm run test:smoke
npm run test:runs
npm run test:admin
npm run test:extensions
```

以下验收会调用配置的模型并创建项目。第一条打印项目 ID，第二条在该项目上验证对话续改。

```sh
npm run test:agent
npm run test:followup -- <project-id>
```

交付和超时回归可用 `npm run test:acceptance`，脚本会输出验收项目 ID。用 `npm run eval:report -- <project-id>` 查看首次通过、修复后通过和失败统计，以及各角色耗时和调用次数。用 `npm run test:blog -- <博客项目 ID>` 复验「拾光札记」的标签筛选、阅读和返回。

点选修改可通过 `node --env-file=.env.local --import tsx scripts/selection-smoke.ts <project-id>` 验收，检查工具循环完成修改后，目标文本之外的源码保持一致。

2026-12-08 已实测自然语言生成预约应用、协调与工程角色交接、实际工具循环、独立审查和版本交付。浏览器验证了新增预约与状态筛选。继续对话增加日期排序后，原有新增和筛选功能仍可操作。扩展验收验证了替换注册角色、运行中发布 Skill 后保持版本快照和每任务只提交一次版本。其他检查以命令实际结果为准。

个人博客已通过端到端复验。协调、工程和审查角色完成交接并保存可预览版本。桌面和手机浏览器均验证了标签筛选、打开正文与返回文章列表。运行 `node --env-file=.env.local --import tsx scripts/preview-smoke.ts` 可回归预览首帧尺寸、滚动、同名元素定位、会话保持和重新构建后的会话重置。
