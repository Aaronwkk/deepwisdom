# Atoms Demo 技术方案

当前开发以用户最新确认的 Agent 框架目标为准，下面保留原设计供对照。 [Agent 框架开发目标](../product/agent-framework-goals.md)

本方案面向面试挑战，采用 **Next.js App Router + TypeScript LangGraph + PostgreSQL（含 pgvector）+ Monaco Editor + 隔离网页预览**。第一阶段交付可扩展的工作台主框架、基于角色的多 Agent 协作、Skills Router、模板目录和超级管理员后台。用原生 HTML/CSS/JS 和受限 React + Vite 验证两个技术栈能走同一条生成与交付链路。 [可扩展架构设计](./extension-design.md) · [面试挑战拆解](../delivery/interview-demo-guide.md)

## 1. Atoms 能力与方案选型

Atoms 的公开资料可以确认交互行为，本地构建记录补充了一次 Demo 的执行过程。下表的组件、数据结构与运行方式是本方案的选型。Atoms 内部所用的编辑器、编排框架、存储和执行环境目前未知。 [竞品分析](../product/atoms-competitive-analysis.md) · [本地构建记录](../delivery/demo-build-record.md)

| 对标能力 | Atoms 的公开或案例表现 | Demo 的实现 |
| --- | --- | --- |
| 自然语言构建 | 项目聊天显示任务、工具活动和版本交付，团队模式可将任务交给专家。 | LangGraph 在一个任务内调度生成和审查角色。对话区显示实际角色与执行阶段。 [项目聊天](https://help.atoms.dev/zh/articles/12129550-project-chat) |
| 代码编辑 | 文件树、代码编辑、差异查看、选择文件加入聊天、保存并提交编辑会话、下载源码。 | 文件树 + Monaco Editor + Monaco Diff，提供工作草稿和「应用到预览」。手工修改与 Agent 生成共用候选验证和版本提交逻辑。 [代码和文件](https://help.atoms.dev/zh/articles/12129559-code-and-files) |
| 可视化编辑 | 在预览中点选元素，设置属性或提交提示词，可临时预览和批量提交草稿。 | 首版用预览桥接脚本支持点选单个文本元素并提交修改。设备尺寸切换、批量草稿和 Theme 可后续扩展。 [可视化编辑与预览](https://help.atoms.dev/zh/articles/12129553-design-and-preview) |
| 验证和修复 | 本地记录描述了一次 lint 与 build 通过、开发预览仍白屏，修复后重新截图验证的过程。 | 检查文件结构和语法，再用 Playwright 打开候选预览，读取页面启动错误。验证失败时保留上一版。 [本地构建记录](../delivery/demo-build-record.md) |
| 项目历史和发布 | 可查看旧版、恢复或克隆。工作版本修改后，通过独立操作更新线上地址。 | 成功版本用不可变快照。先做版本记录、差异和源码导出，再按需增加恢复和独立发布指针。 [项目历史记录](https://help.atoms.dev/zh/articles/12129557-project-history) · [发布项目](https://help.atoms.dev/zh/articles/12129577-publish-your-project) |
| 云能力和团队扩展 | 官方提供认证、数据库、存储、支付、外部连接器，以及调研和增长角色。 | 首版通过角色和工作流注册扩展分工，通过模板和运行器注册扩展技术栈。生成应用的云能力按后续场景接入。 [Atoms Cloud](https://help.atoms.dev/zh/articles/12129561-atoms-cloud) · [AI 智能体](https://atoms.dev/zh/ai-agents) |

## 2. 总体架构

以单用户演示、单项目同一时刻只运行一个变更任务为初始约束。仓库用一套 TypeScript，启动时运行 Next.js 工作台、执行任务的 Node.js worker 和独立的预览服务。Next.js 和 worker 通过 `DATABASE_URL` 连接同一个 PostgreSQL 数据库，保存项目元数据、版本、草稿、任务和事件。预览产物存本地持久目录，部署主机还需能运行 Chromium。

数据库初始化时启用 pgvector 扩展，为后续语义检索提供向量字段和相似度查询。首版上下文直接读取基线文件、变更摘要和用户选区。等模板或项目资料增多、确实需要按语义查找时，再将资料片段转换为向量，按项目和来源版本筛选后检索。 [pgvector](https://github.com/pgvector/pgvector)

```mermaid
flowchart LR
    Browser[浏览器工作台] --> Next[Next.js API]
    Admin[超级管理员后台] --> Next
    Next --> DB[(PostgreSQL 项目、任务、Skills 与模板)]
    Worker[Node.js Worker] --> DB
    Worker --> Graph[LangGraph 工作流]
    Graph --> Router[Skills Router]
    Router --> DB
    Graph --> Roles[已注册 Agent 角色]
    Roles --> Model[模型 API]
    Graph --> Artifacts[候选与版本产物]
    Graph --> Check[Playwright 验证]
    Browser -->|iframe| Preview[独立预览源]
    Check --> Preview
    Preview --> Artifacts
    Next -->|SSE 状态事件| Browser
```

- **工作台。** `/projects/[id]` 包含对话、进度、预览、文件与 Diff。用客户端组件管理编辑器、快捷键、SSE 和 iframe。模型密钥、文件校验以及版本写入在服务端处理。
- **任务执行层。** API 把任务写成 `queued` 并返回任务 ID。worker 领取任务，把阶段与结果落库。浏览器关闭或 SSE 断线时，worker 继续处理；进程重启后的恢复规则见第 7 节。
- **扩展目录与后台。** `/admin` 管理 Skills 和模板。服务端以已验证会话中的用户 ID 匹配固定的超级管理员配置。运行器、Agent 角色和工作流通过代码注册。 [可扩展架构设计](./extension-design.md)
- **项目和预览。** 项目文件是可编辑源码，预览产物是为浏览器准备的文件集合。浏览器按版本加载产物，同一个产物也供 Playwright 验证。项目存储负责版本提交，预览服务负责读取产物。

## 3. LangGraph 如何执行生成与修复

首版用 LangGraph.js `StateGraph` 调用已注册的 Agent 角色。生成与审查是验证协作的示例角色，各有独立输入输出和角色 Skill。读取文件、应用候选、构建验证和提交由确定性的节点执行。首建和续改都可返回小项目的完整文件集合，服务端计算文件差异。 [角色契约与路由设计](./extension-design.md)

| 节点 | 输入和产出 | 执行规则 |
| --- | --- | --- |
| `loadContext` | 读取 `baseVersionId` 对应的文件、用户需求、已应用的变更摘要、用户选区和项目模板。 | 任务创建时固定基线。worker 在首个角色执行前保存模板、角色、工作流和 Skill 的版本快照。 |
| `generate` | 生成角色返回 `summary` 和 `files`，每项含 `path` 和 `content`。 | 用 schema 和模板规则校验结构、路径、编码、单文件和总大小。 |
| `review` | 审查角色读取候选与用户目标，输出结论和可定位的问题。 | 审查通过后构建。可修正的问题进入修复。 |
| `buildCandidate` | 将完整候选文件打包成不可变预览产物。 | 每次尝试独立标识，候选路径与已交付版本隔离。手工改动也从这个节点进入。 |
| `verify` | 检查入口、CSS 和 JS 语法、加载预览并产生诊断。 | 错误包含阶段、文件和可用行号。项目有指定验收步骤时才执行对应交互测试。 |
| `repair` | 将候选文件与审查或运行诊断交给生成角色修复。 | 自动修复最多一次，再走审查、构建和验证。模型凭证无效、基础设施故障或基线冲突直接返回失败。 |
| `commitVersion` | 保存文件集合、预览产物引用和变更摘要。 | 事务内比较当前版本与基线，一致才更新版本指针。失败或过期任务的候选产物进入清理。 |

图状态保留 `runId`、`projectId`、`baseVersionId`、执行快照引用、请求、候选引用、诊断和修复次数。项目文件、任务状态及用户可见事件随业务事务持久化。首版可从当前基线发起新的重试任务。需要精确恢复到某个图节点时，再引入 LangGraph checkpointer，并用 `runId` 关联图执行与业务记录。恢复前仍要验证任务有效、基线可写和提交动作幂等。

进度卡片来自节点开始、完成和失败事件。可显示「读取了 3 个文件」「正在验证预览」「修复了一处脚本启动错误」等执行摘要。日志记录阶段耗时、模型用量、修复次数和失败类别，敏感值在记录前脱敏。

## 4. 代码编辑与视觉编辑

### 代码编辑器

Monaco 作为 Next.js 客户端组件动态加载。文件树按项目文件路径构造。按 `projectId` 和 `path` 管理 Monaco 文档模型，切换文件时保留选区和撤销状态，在退出项目时释放。项目改为查看历史版本时，以独立文档模型进入只读模式。

| 用户操作 | 处理方式 |
| --- | --- |
| 编辑或保存文件 | 当前标签内容写入草稿。草稿绑定 `baseVersionId`，保存反馈区分草稿已保存和预览已更新。 |
| 查看 Diff | 左侧展示基线版本，右侧展示草稿或最近交付版本。变更列表展示新增、修改和删除。 |
| 应用到预览 | 基线快照和草稿合成候选文件，走 `buildCandidate → verify → commitVersion`。校验失败时保留编辑内容和错误定位。 |
| 即时预览草稿 | 可作为后续增强。使用临时产物地址，标示「草稿预览」。用户应用成功后切换到成功版本。 |
| 选中代码加入聊天 | 发送路径、行范围、选中的文本和基线版本。服务器确认引用与该版本相符。首版有未应用草稿时，先提示应用或丢弃，再运行 Agent。 |
| 同时从两处提交 | UI 显示项目正在构建。服务端以单项目任务约束及版本比较兜底，后提交的一方收到当前版本号并可重新应用。 |
| 下载或恢复 | 导出指定版本的源码 ZIP，不含工作台配置和密钥。恢复时基于目标版本的快照创建一条新版本记录，能从历史里追溯。 |

### 元素点选和结构化修改

首版在预览产物里嵌入受控桥接脚本，通过 `postMessage` 传回选中元素的稳定标识、边界和当前版本。父页面校验 iframe 来源窗口、预览会话标识和消息格式，接受选择和预览状态事件。首版只修改单个文本元素。

初次生成时为可编辑元素写入稳定的 `data-edit-id`。局部变更以 `versionId + elementId + 属性变更` 带给 Agent 或确定性的编辑工具。局部反馈可先在 iframe 内应用临时样式，请求提交后仍走候选验证和版本提交。收到过期版本或找不到元素时提示重新选择。跨页面主题可将调色板、字体、间距统一为模板 CSS 变量，通过同样的版本流程应用。 [Atoms 可视化编辑与预览](https://help.atoms.dev/zh/articles/12129553-design-and-preview)

## 5. 预览、验证与发布

| 层级 | 首版设计 | 何时演进 |
| --- | --- | --- |
| 预览产物 | 按模板选择静态运行器或隔离的受限 React + Vite 运行器。两者都交付静态产物。iframe 使用 `sandbox="allow-scripts allow-forms"`，在独立源上运行。 | 新的输出格式或技术栈使用已定义的模板、运行器与预览契约接入。 |
| 访问边界 | 预览使用短时、限定单产物的访问地址，静态资源沿同一地址范围加载。预览服务独立于工作台登录态。通过 CSP 限制连接、脚本与资源来源，默认使用模板内资源。 | 用户需要外部资产或云服务时，再显式定义可用服务及连接范围。 |
| 启动验证 | Playwright 打开与工作台等价的 iframe 预览容器，检查文档加载、应用根节点、首次 JS 异常、必要资源请求和超时。通用检查标记为「可启动」。 | 为固定演示场景增加语义和交互断言。更复杂的应用可按项目保留关键路径测试、截图和运行日志。 |
| 运行数据 | 示例应用运行状态放在内存。工作台保存的是项目源码和版本。切换版本时重新加载应用，运行数据会随预览重置。 | 用户需要跨刷新保存时，为生成应用提供独立存储，再定义迁移与恢复策略。 |
| 预览与发布 | 成功版本更新 `headVersionId`，新版 iframe 加载完成后切换。首版通过工作台即时预览与 ZIP 交付。 | 发布时由独立操作写入 `publishedVersionId`，公开 URL 读取这一指针；已验证的历史版本也可重新发布。 |

预览脚本需要在沙箱里保留错误位置时，可以为固定脚本入口使用匿名跨源加载，并仅为签名静态资源提供所需的 CORS 响应头。访问地址在查看旧版或过期后重新签发。验证端将页面崩溃、资源加载失败和脚本异常归到不同错误类别，供修复和验收判断。

受限 React 运行器使用固定依赖，在与应用服务隔离的构建环境中读取生成文件和模板，设定编译超时与资源配额。本地记录中的 Vite 开发预览白屏说明了构建产物通过检查以后仍需要在实际预览环境打开页面。 [本地构建记录](../delivery/demo-build-record.md)

## 6. 最小数据模型与接口

| 表或记录 | 关键字段 | 用途 |
| --- | --- | --- |
| `projects` | `id`、`head_version_id`、`template_version_id` | 当前工作版本和创建项目时绑定的模板版本。 |
| `versions` | `id`、`project_id`、`parent_id`、`source_run_id`、`source_files`、`artifact_id`、`summary`、`template_version_id` | 保存不可变文件快照、变更关系、预览和使用的模板版本。小项目的文件集合用 PostgreSQL 的 `jsonb` 保存。 |
| `drafts` | `project_id`、`base_version_id`、`revision`、`changed_files`、`updated_at` | 保存尚未应用的手工修改。单用户方案中每项目一份，持久化时用 `revision` 检查跨标签冲突。 |
| `runs` | `id`、`project_id`、`base_version_id`、`request_id`、`kind`、`request_payload`、`status`、`error_code`、`result_version_id`、`execution_manifest` | 保存用户请求、执行快照及结果。`kind` 区分 Agent 和代码编辑应用。`project_id + request_id` 去重。 |
| `run_events` | `run_id`、`seq`、`type`、`payload`、`created_at` | 记录执行进度。以 `run_id + seq` 排序与去重，支持断线回放。 |

以下 API 是建议的契约，前端和 worker 可据此并行开发。

| 接口 | 契约 |
| --- | --- |
| `POST /api/projects` | 按指定或默认模板版本创建项目，返回 `projectId` 和可为空的 `headVersionId`。 |
| `GET /api/projects/:id` | 返回当前版本、草稿和活动任务摘要，供页面首次加载或断线重建状态。 |
| `PUT /api/projects/:id/draft` | 保存手工草稿，包含 `baseVersionId`、预期草稿 `revision` 和变更文件。基线或草稿版本过期时返回冲突。 |
| `POST /api/projects/:id/runs` | 提交 `requestId`、`baseVersionId` 及任务类型。Agent 传需求。应用草稿时提交当前变更，或引用已保存的草稿 `revision`，在创建任务时冻结内容。返回 `202` 和 `runId`。重复 ID 且请求相同时返回原任务，不同请求返回冲突。 |
| `GET /api/projects/:id/runs` | 分页返回本项目的需求、运行摘要和版本链接，用于刷新后还原对话。 |
| `GET /api/runs/:runId/events` | SSE 返回 `stage_started`、`stage_completed`、`version_committed` 和 `failed` 等事件。用事件序号恢复，客户端按序号去重，任务终止后关闭流。 |
| `GET /api/projects/:id/versions` | 返回当前版本和历史版本摘要，供历史选择和 Diff 使用。 |
| `GET /api/projects/:id/versions/:versionId` | 返回指定版本的文件与摘要，以及按需签发的预览地址。 |
| `GET /api/projects/:id/versions/:versionId/export` | 下载指定版本的源码 ZIP，可作为后续能力。 |

初始任务在 API 事务中校验项目基线并创建运行记录。SSE 通过持久事件读取进度，从 `Last-Event-ID` 或初始查询游标继续，空闲时发送心跳。页面刷新可先读项目和运行状态，再订阅活动任务。版本提交和终止事件在一个事务内写入，确保重连后得到一致结果。 [Skills 和模板管理接口](./extension-design.md)

## 7. 一致性、失败恢复与验收

- **并发。** 在 PostgreSQL 为 `runs(project_id)` 建立部分唯一索引，只覆盖状态为 `queued` 或 `running` 的记录。worker 用短事务把任务从 `queued` 更新为 `running`，再调用模型。提交版本时在事务内锁住项目行，用 `IS NOT DISTINCT FROM` 比较当前版本与 `baseVersionId`，支持空项目的首次提交。版本写入、当前版本更新、任务结束与终止事件共享事务。每个任务最多生成一条版本记录。应用持久化草稿成功后，只清除 `revision` 与提交时一致的草稿。 [PostgreSQL 部分索引](https://www.postgresql.org/docs/current/indexes-partial.html)
- **重启和重跑。** 单机单 worker 启动时，将上一进程遗留的 `running` 任务结束为可重试失败，继续领取 `queued` 任务。用户重试使用新请求 ID，从当前版本重新开始。多 worker 演进时，为领取任务增加租约和提交校验，避免失去租约的执行者写入版本。
- **数据库与预览产物。** 先完整写入产物并完成验证，再将产物引用随版本事务提交。提交失败时保留已有成功版本，清理过期且未被任务或版本引用的候选产物。版本引用的产物由保留策略管理。
- **超时与诊断。** 模型调用、验证和任务分别配置上限。出现超时、解析失败或预览异常时，返回当前阶段、错误类别和可重试状态。第一版无可用版本时展示空态与重试入口。

| 验收项目 | 可检查的结果 |
| --- | --- |
| 首轮生成与续改 | 从聊天生成求职看板。新增岗位并按状态筛选。通过下一轮提示加入截止日期排序，继续通过原有筛选用例。 |
| 手工编辑与 Diff | 在 Monaco 修改标题，保存草稿后当前预览仍显示旧标题。应用成功后预览与代码都显示新标题，Diff 显示变更。 |
| 验证失败与恢复 | 提交含语法错误的草稿。运行记录显示诊断，草稿仍可编辑，旧版仍可操作。修好后重试，只增加一条成功版本。 |
| 请求去重与续订阅 | 重发相同 `requestId`，返回同一个 `runId`。断开 SSE 后重新连接，事件顺序与最终版本可恢复。 |
| 基线冲突 | 在两个标签打开同一版本。第一个应用修改成功，第二个用旧基线提交后收到冲突，当前版本仍指向第一个提交。 |
| 从零启动和通用性 | 按 README 启动 PostgreSQL，执行数据库迁移并确认 `pg_extension` 中存在 `vector`。启动三个应用进程，另建一个预算计算器，输入固定金额得到可核对的结果。 |

记录首个进度事件耗时、首个可运行版本耗时、首次验证通过率、修复通过率和单任务模型用量。用看板和预算计算器的固定提示重复测试，在有数据后再决定是否引入更复杂的编排和构建能力。

## 8. 开发顺序与交付边界

第一阶段先贯通注册、路由、角色协作与版本提交，再完成工作台的三个编辑入口和管理员管理流程。 [Atoms Editor 首版开发计划](../delivery/first-release-plan.md)

| 阶段 | 交付内容 | 完成标准 |
| --- | --- | --- |
| P0 | 工作台、Skills Router、模板、运行器、管理员页面、多 Agent 角色和工作流注册、SSE、版本保存、基础 Monaco 与单元素点选 | 两种技术栈共用同一条交付链路。能演示角色交接、对话续改、手工修改、点选修改、权限检查和失败恢复。 |
| P1 | Diff、草稿持久化、版本查看、代码选区加入聊天 | 刷新后能继续编辑草稿，回看前一版并比较差异，能将选中的代码作为续改上下文。 |
| P2 | Theme、ZIP 导出、公开发布或更多技术栈与角色 | 按用户场景扩展并用对应模板、运行器或角色验收。 |

项目可按 `app/`、`components/workspace/`、`src/agent/`、`src/projects/`、`src/preview/` 和 `scripts/` 组织。README 提供模型凭证和 `DATABASE_URL` 的配置方式、本地运行步骤、数据库迁移命令、生成模板的限制、演示输入与故障测试步骤。本地用支持 pgvector 的 PostgreSQL 实例，初始化时执行 `CREATE EXTENSION IF NOT EXISTS vector`。该方案是设计稿，接口、SDK 接入和运行时行为待实现后按上表验收。 [Next.js Route Handlers](https://nextjs.org/docs/app/getting-started/route-handlers) · [LangGraph JavaScript 文档](https://docs.langchain.com/oss/javascript/langgraph/overview) · [Monaco Editor](https://microsoft.github.io/monaco-editor/)
