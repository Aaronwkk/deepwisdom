# Atoms Agent 工作流

以「给预约页面加日期筛选」为例。用户在工作台发出需求，协调 Agent 制定计划，开发 Agent 修改现有源码并操作预览，审查 Agent 检查候选代码。服务端验证通过后提交新版本，聊天里出现可以打开的预览。本页对应当前代码注册的 `web-app@2` 工作流。[开发目标](../product/agent-framework-goals.md) · [架构设计](./extension-design.md)

## 从聊天请求到版本交付

```mermaid
flowchart TD
    Chat["工作台聊天提交需求"] --> Queue["Next.js 校验基线并写入 PostgreSQL 队列"]
    Queue --> Worker["Worker 领取任务，加载基线及执行配置"]
    Skills["Skills Router 按技术栈、角色和任务类型匹配"] --> Worker

    subgraph Graph["LangGraph · web-app v2"]
        Plan["协调 Agent · 制定计划和验收项"] --> Generate["开发 Agent · 读写文件、构建并检查候选预览"]
        Generate --> Review["审查 Agent · 核对候选代码"]
        Review -->|通过| Build["服务端构建交付产物"]
        Build -->|通过| Verify["浏览器验证"]
        Verify -->|通过| Commit["事务保存新版本并更新当前版本"]
        Review -->|返回诊断| Repair{"生成任务还有修复次数？"}
        Build -->|返回诊断| Repair
        Verify -->|返回诊断| Repair
        Repair -->|回传诊断，最多修复一次| Generate
        Repair -->|修复次数用尽或属于手工编辑| Fail["任务失败，可重新提交"]
    end

    Worker -->|聊天需求| Plan
    Worker -->|手工应用草稿| Build
    Commit --> Delivery["聊天显示交付结果，打开新版本"]
    Fail --> Error["聊天显示失败原因，可继续访问当前版本"]
```

1. **提交与领取。** API 在事务中检查项目基线、请求 ID 和是否已有活动任务，将任务写成 `queued`，返回 `202` 和 `runId`。相同项目下，以同一个请求 ID 重发相同内容会拿到原任务 ID。Worker 从 PostgreSQL 领取最早入队的任务，将状态改为 `running`。[提交接口](../../app/api/projects/[id]/runs/route.ts) · [任务存储](../../src/runs/repository.ts) · [Worker](../../scripts/worker.ts)
2. **加载上下文。** Worker 根据任务的 `baseVersionId` 读取当时的源码，解析该版本的模板与运行器。Skills Router 优先使用模板为该角色指定的必需版本，再从启用且已发布的 Skill 中补充匹配项。任务记录包含模板、运行器、工作流、角色与 Skill 的版本，供排查时追溯。[上下文加载](../../src/agent/context.ts) · [Skills Router](../../src/skills/router.ts)
3. **角色交接。** 协调角色通过 `submit_plan` 交付结构化计划。开发角色接收需求、计划、源码、Skill 及上一轮诊断，通过项目工具生成候选。审查角色检查是否满足需求，返回审查结论与诊断。LangGraph 根据这些结果决定构建、修复或结束。[角色定义](../../src/agent/roles.ts) · [计划工具](../../src/agent/coordinator.ts) · [LangGraph 节点与分支](../../src/agent/graph.ts)
4. **交付与显示。** 服务端按项目运行器重新构建候选文件，再用 Chromium 验证预览。提交事务再次核对当前基线，一起写入源码版本、更新项目当前版本和任务状态，并记录 `version_committed` 事件。浏览器通过 SSE（服务端事件流）按事件序号读进度，断线后可以从上次的序号继续读。[浏览器验证](../../src/preview/verify.ts) · [版本提交](../../src/agent/graph.ts) · [事件接口](../../app/api/runs/[id]/events/route.ts)

## 开发 Agent 的工具循环

Harness 是执行模型工具请求的代码。它把角色允许使用的工具和参数格式交给模型。模型提议调用哪个工具，Harness 检查工具是否在白名单中、校验参数，执行后再把结果送回模型。例如模型用 `read_file` 找到预约列表的筛选逻辑，调用 `replace_in_file` 修改它，再用 `build_project` 和 `inspect_preview` 检查效果。[Harness](../../src/agent/harness.ts) · [项目工具](../../src/agent/tools.ts)

每次修改都会推进候选文件的修订号。只有最新修订通过构建和预览检查，`finish_task` 才接收候选及其变更摘要，随后由 LangGraph 交给审查角色。开发角色的一次调用最多进行 40 轮模型工具交互。整个图执行受 Worker 的 10 分钟期限约束。工具循环中的修正以模型轮数计，图里的自动修复由 `maxRepairs` 单独约束。[角色预算](../../src/agent/roles.ts) · [交付工具](../../src/agent/tools.ts) · [Worker 期限](../../scripts/worker.ts)

## 失败与恢复

| 场景 | 当前行为 |
| --- | --- |
| 新候选被审查拒绝，或构建、浏览器验证返回诊断 | 生成任务最多把诊断交回开发 Agent 修复一次，再审查和验证。仍有诊断时记录失败，用户可以继续打开原版本。 |
| 手工草稿构建或验证失败 | 手工编辑从构建节点进入。失败后草稿仍可编辑，当前预览继续使用已提交版本。 |
| 执行超时或 Worker 重启 | Worker 将超时任务或启动时遗留的 `running` 任务标记为失败。用户从现有版本重新提交。 |
| 发送请求或交付时发现基线过期 | 提交请求时返回冲突，交付时事务回滚。用户刷新后可基于当前版本重新发起任务。 |

[任务冲突和失败记录](../../src/runs/repository.ts) · [图的修复和提交逻辑](../../src/agent/graph.ts) · [Worker 恢复逻辑](../../scripts/worker.ts)

## 扩展与验收

当前场景是单个 Worker 执行网页构建，同一项目只允许一个活动任务。队列、版本和事件共用 PostgreSQL，项目当前版本与任务结果可以在同一个事务中提交。评估引入多个 Worker 前，可以先量化排队时长和执行时长，再决定是否调整现有的单 Worker 锁、任务认领和中断恢复机制。[Worker](../../scripts/worker.ts) · [扩展架构](./extension-design.md)

- **增加角色。** 在角色注册表定义角色版本、能力与实现。在工作流的 `preparation` 列表接入准备角色，其计划或结构化上下文会传给后续角色。用扩展验收脚本检查角色替换和运行中的版本固定行为。[角色与工作流注册](../../src/agent/roles.ts) · [扩展验收脚本](../../scripts/extensions-smoke.ts)
- **增加技术栈或 Skill。** 注册对应运行器，让项目模板引用该运行器及必要的 Skill 版本。Skill 可以在管理员页面维护，按已声明的技术栈、角色和任务类型参与匹配。[运行器注册](../../src/core/extensions.ts) · [Skills Router](../../src/skills/router.ts)
- **跟跑一次任务。** 按 README 启动数据库、预览服务、Worker 和工作台。可以用现有预约项目提交日期筛选需求，在工具记录里看计划、文件变更和预览检查。交付后分别操作日期筛选和原有预约功能。也可以用 `npm run test:agent` 建立验收项目，再以 `npm run test:followup -- <project-id>` 验证续改。这些命令会调用配置的模型。[本地启动与验收](../../README.md) · [续改验收脚本](../../scripts/agent-followup-smoke.ts)

## 常见问题

**为什么开发 Agent 检查过预览，服务端还要再验证一次？** 开发 Agent 的工具检查帮助它在执行中发现问题，例如筛选按钮点击后页面结果是否符合预期。审查通过后，服务端对最终候选重新构建和验证，再提交对应产物。排查交付问题时，可以分别看工具检查中的业务操作和最终阶段的构建、运行诊断。[工具行为](../../src/agent/tools.ts) · [服务端阶段](../../src/agent/graph.ts)

**用户关掉页面后，为什么回来还能看到结果？** 任务在提交后由 Worker 执行，进度事件保存在 PostgreSQL。重新打开项目时，工作台先读取任务列表，再订阅仍在执行的任务。若是 Worker 进程中断，重启后会把遗留运行标记为失败，并提示重新提交。[工作台](../../src/components/studio.tsx) · [Worker](../../scripts/worker.ts)
