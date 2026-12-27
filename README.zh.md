# 📦 @goodandready/dsh-moa

<div align="center">

<h3>面向 DeepSeek Harness 的 Mixture of Agents (MoA) 多模型协作与代码综合引擎</h3>

<p align="center">
  <a href="https://www.npmjs.com/package/@goodandready/dsh-moa"><img src="https://img.shields.io/npm/v/@goodandready/dsh-moa.svg?style=for-the-badge&color=6366f1&labelColor=1e1b4b" alt="npm version"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/github/license/GooDAnDReaDY/dsh-moa.svg?style=for-the-badge&color=10b981&labelColor=064e3b" alt="license"></a>
  <a href="https://github.com/topics/dsh-plugin"><img src="https://img.shields.io/badge/DSH-Plugin-8b5cf6.svg?style=for-the-badge&labelColor=2e1065" alt="DSH Plugin"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/Node-20%2B-f59e0b.svg?style=for-the-badge&labelColor=451a03" alt="Node version"></a>
</p>

<p align="center">
  <a href="https://goodandready.app/"><img src="https://img.shields.io/badge/作者所有项目-goodandready.app-ff4500.svg?style=for-the-badge&logo=rocket&logoColor=white&labelColor=1a1a2e" alt="GoodAndReady 作品展"></a>
</p>

<p align="center">
  <a href="README.md"><b>🇬🇧 English</b></a> •
  <a href="README.ru.md"><b>🇷🇺 Русский</b></a> •
  <a href="README.zh.md"><b>🇨🇳 中文说明</b></a>
</p>

<table align="center">
  <tr>
    <td align="center">
      ⭐ <strong>如果您喜欢这个插件，请在 GitHub 上为它点亮 Star</strong> — 这能让我知道插件对您有用，并鼓励我继续开发和维护它。
      <br><br>
      🐛 <strong>如果您发现 Bug 或希望增加功能</strong>，请使用任意语言在 GitHub 上提交 Issue — 我会评估您的建议，并在后续版本中实现有价值的改进。
    </td>
  </tr>
</table>

</div>

---

## 环境要求

- DeepSeek Harness (DSH) **`>=0.1.7-rc.2 <0.4.0-0 || >=0.3.0-alpha.1 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0`**
- Node.js **20+**
- DSH `web` 配置档 —— 设置卡片、输入框 `/moa` 触发器与 MoA WebUI 均运行在浏览器半区

## ⚡ 概述与解决的核心痛点

在面对复杂的软件工程任务时，单一模型生成往往容易受到视角盲区、架构幻觉以及生成质量不稳定的限制。当用户输入模糊或缺乏技术细节的提示词时，单一模型容易做出主观假设，生成未经充分验证的单体代码。

**`@goodandready/dsh-moa`** 通过 `/moa` 斜杠命令将 **Mixture of Agents (MoA)** 混合智能体架构原生引入 DeepSeek Harness：

1. **自适应澄清问卷 (Questionnaire Gate)**：针对宽泛或不明确的提示词，顾问模型（Proposers）自动提炼关键分歧点，裁判模型（Judge）在生成代码前合成结构化的 2–4 题交互式问卷。
2. **多模型并行生成与工作区沙箱隔离**：多个独立模型并行分析任务。每个候选方案的文件生成均写入按运行隔离的磁盘沙箱 (`.moa/<runId>/candidate-N/`)，彻底避免跨模型污染与跨运行冲突。
3. **旗舰裁判模型评估与文件自动提升 (Promotion)**：深度推理模型对所有候选方案进行交叉评审，通过机器标记 (`WINNER_CANDIDATE_INDEX: N`) 评选胜出方案，并将胜出者的完整文件自动同步到项目根目录。
4. **极简对话摘要与 Token 节省**：对话界面不输出冗长的原始代码块，而是生成整洁的文件清单与架构设计摘要。
5. **单轮会话即时恢复**：作为一次性会话修改器运行，任务完成后自动恢复用户原本的会话主力模型。
6. **动态定价目录与 Token 成本估算**：300+ 模型的实时价格自动从 OpenRouter 公开目录后台获取（无需鉴权，缓存于 `~/.dsh/storages/dsh-moa-catalog.json`，24 小时刷新），同时支持直连厂商价格与 `settings.yaml` 中的自定义 `prices` 覆盖。
7. **增量修改模式 (Refinement Mode)**：自动感知现有代码库上下文，生成精确的增量修改而非破坏性的整文件重写。
8. **快速模式与自定义评审标准**：面向快速任务的单模型极简管线，以及可自定义的裁判评审准则。
9. **运行历史与胜率排行榜**：对每一类运行（综合、快速模式、问卷）进行持久化记录，并内置 REST 端点（`/dsh-moa/history`、`/dsh-moa/leaderboard`、`/dsh-moa/runs/<id>`）。
10. **Live Canvas 一键预览（可选）**：当同一 profile 中安装了 `@goodandready/dsh-live-canvas` 时，提升到项目根目录的 HTML 会被推入其沙箱，MoA 回答附带一键预览链接；未安装时该步骤静默跳过。
11. **交互式工作台 (1-10分文件打分、自由混搭、最优模型粘合与裁判复审)**：裁判对每个候选模型生成的每个文件进行 1–10 分打分并列出优缺点。用户可在 WebUI 中自由勾选组合所需文件；当轮最高分模型被调用以粘合协同跨文件导入与类型接口，随后由裁判进行最终复审。支持配套插件 [`dsh-time-machine`](https://github.com/goodandready/dsh-time-machine) 在文件提升前创建影子 Git 回滚快照。
12. **对抗性白帽安全模糊测试关卡 (#302)**：红队安全审计器在裁判前检查 SQLi、XSS、命令注入、路径穿越、ReDoS 和原型污染漏洞，发现严重漏洞时触发 `SECURITY_VETO` 否决。
13. **代码事实与 API 验证链关卡 (CoVe) (#314)**：独立的裁判前事实核验，生成针对性 API 问题并对照标准库及项目配置清单，杜绝调用虚构不存在的幻觉方法。
14. **静态入口点分析关卡 (#315)**：静态校验候选代码的入口点声明。出于安全考虑，运行期执行不可信候选代码已被禁用（不使用 `node:vm`/eval），关卡返回 skipped 的静态-only 结果，不再伪造 ops/sec 或堆内存指标 (#405)。
15. **候选测试套件变异测试关卡 (#316)**：注入 AST 级别故障变异以计算变异得分（消灭 vs 存活变异体），剔除恒真废测试与虚假测试套件。
16. **混合隐私边缘 MoA 与云端裁判脱敏 (#306)**：本地 MiniPC 边缘模型在内网读取代码生成方案，在提交给外部云端裁判前自动脱敏绝对路径、内网 IP 与 API 密钥。
17. **异构投机解码加速 (#317)**：本地小模型快速生成投机代码草稿块，云端旗舰模型单次批处理验证与完善，首包延迟降低 2-3 倍。
18. **成本与质量帕累托前沿滑块 (#307)**：互动式调节成本、质量与延迟的帕累托平衡，实时预估单轮开销与耗时。
19. **刚性 Token 预算保护与动态缩放 (#319)**：发送前严守费用上限，超出时自动将昂贵云端模型降级为本地边缘模型以确保不超支。

---

## 🏗️ 架构图

```mermaid
graph TD
    subgraph Input ["用户交互 (聊天输入框)"]
        Cmd["斜杠命令: /moa [preset] &lt;prompt&gt;"]
        Gate{"模糊需求判断"}
        QModal["交互式澄清问卷<br/>(多选选项与自定义输入)"]
    end

    subgraph Proposers ["并行顾问模型层 (Proposers)"]
        P1["提案模型 1<br/>(创新方案)"]
        P2["提案模型 2<br/>(替代架构)"]
        P3["提案模型 3<br/>(高性能策略)"]
        WS1[".moa/<runId>/candidate-1/<br/>(隔离文件)"]
        WS2[".moa/<runId>/candidate-2/<br/>(隔离文件)"]
        WS3[".moa/<runId>/candidate-3/<br/>(隔离文件)"]
    end

    subgraph Judge ["综合评估与提升层 (Judge)"]
        Aggregator["旗舰裁判模型<br/>(交叉对比与代码审查)"]
        WinnerMarker{"WINNER_CANDIDATE_INDEX"}
        Promote["提升胜出者文件<br/>(移至根目录并清理沙箱)"]
        Summary["紧凑型摘要<br/>(文件清单与架构亮点)"]
    end

    Cmd --> Gate
    Gate -->|需求宽泛/模糊| QModal
    QModal -->|用户确认选项| P1 & P2 & P3
    Gate -->|需求明确/详尽| P1 & P2 & P3
    P1 --> WS1
    P2 --> WS2
    P3 --> WS3
    WS1 & WS2 & WS3 --> Aggregator
    Aggregator --> WinnerMarker
    WinnerMarker --> Promote
    Promote --> Summary
```

---

## ✨ 特性与能力

### 1. 斜杠命令 (`/moa`) 与实时补全
深度集成于 DeepSeek Harness 输入框。输入 `/moa` 即可触发预设菜单与自动补全：

```text
/moa 开发一个包含图表与 WebSocket 实时更新的响应式仪表盘
```

或指定命名预设：

```text
/moa code-review 审查身份验证中间件和安全边界
```

等效的 flag 形式：

```text
/moa --preset=deep-reasoning 逐步求解这道数学题
```

或直接提升候选者方案（支持指定 runId 与候选序号）：

```text
/moa promote 2
/moa promote <runId> 2
```

针对失败测试/CI 的闭环修复：

```text
/moa --fix
/moa --fix <失败日志或修复说明>
```

### 2. 自适应澄清问卷
当需求过于抽象（例如 *"制作一个计算器"*）时，系统会在生成代码前主动询问 UI 风格、数据持久化方式或框架偏好。

### 3. 并行调用与实时心跳反馈
* 多个顾问模型并发执行，并伴随实时心跳进度条 (`⏳ [3s] Processing...`，显示各模型独立进度)。
* 自动清理顾问上下文中的冗余系统提示词与工具定义，消除“缺少工具”的拒绝报错并大幅节约 Token。

### 4. 磁盘级沙箱隔离与胜出者提升
与仅停留在聊天文本层面的 MoA 不同，`dsh-moa` 针对真实工程项目：
* 每次运行使用独立的 `.moa/<runId>/` 根目录，各提案模型在 `candidate-1/`、`candidate-2/` 等子目录生成工程代码，清理时不会删除其他运行的数据。
* 裁判模型对比各版本实现，通过 `WINNER_CANDIDATE_INDEX: N` 指定最优方案。
* 胜出方案自动提升至项目根目录，临时沙箱随后自动清理。
* 支持随时通过命令 `/moa promote [runId] <candidateIndex>` 或 UI 界面一键手动提升指定候选者的方案。提升失败时保留候选工作区以便重试，并拒绝指向工作区外部的目标符号链接（包括悬空链接）。

### 5. 原生设置卡片与预设管理
在 `设置 → 插件 → Mixture of Agents` 中可视化配置模型：
* 配置顾问模型列表（快速生成多样化构想）。
* 配置裁判模型（强推理模型进行严谨审查）。
* 自定义命名预设（默认内置 14 个：`default`, `fast`, `deep-reasoning`, `auto`（按实测任务复杂度自动升级到 fast/balanced/deep）, `balanced`（双候选+评审，按实测关闭同行评审）, `deep`（三候选+安全关卡，同行评审可手动开启）, `code-review`, `security-audit`, `bug-hunter`, `refactor-cleanup`, `frontend-ui`, `deep-architect`, `math-logic`, `creative-brainstorm`），支持裁判评审准则与温度等全部 `PresetSchema` 参数。
* 启用/停用 MoA 开关并查看真实的主机状态徽章；遥测网格展示总运行次数与平均运行成本。

### 7. 候选方案差异对比器 (Candidate Diff Viewer)
直接在界面中可视化对比顾问方案之间以及顾问与裁判综合方案之间的逐行差异。支持文件筛选、增删改高亮，基于纯 JavaScript LCS 差异算法，零第三方依赖。

### 8. 提升前 Git 快照检查点 (`dsh-time-machine`)
在将胜出候选者的文件提升并覆盖至项目根目录前，`dsh-moa` 自动调用本地 `dsh-time-machine` 建立影子 Git 检查点 (`moa-pre-promotion: candidate-N`)。如 `dsh-time-machine` 未安装或无法访问，文件提升将被阻断以防止未备份的项目文件被意外覆盖（仅在明确不需要检查点时可通过 `force: true` 覆盖）。

### 9. 自动化测试执行网关 (Automated Test Execution Gate)
当启用 `test_gate_enabled: true` 并配置 `test_command`（如 `npm test` 或 `pytest`）时，候选代码将在 Node.js 原生权限模型（`--permission`）与运行时防护栏（`lib/moa-sandbox.js`）下执行。始终禁止创建子进程（不传 `--allow-child-process`，#260）。`npm test` / `pnpm test` / `yarn test` 从可信工作区 `package.json` 解析，候选创建的 manifest 无法覆盖可信测试脚本；仅当可信工作区没有 manifest 时，才允许候选 manifest 运行纯 `node ...` 且参数为安全字面量的脚本，并以 `shell: false` 直接启动。生成的候选命令与路径会校验是否越出执行/候选目录，硬超时会终止子进程并以 124 退出。裁判获取客观结果、耗时与输出日志；自定义 `test_command` 属于受信任的运维配置。

### 10. 多裁判小组与共识投票 (Multi-Judge Panel)
当启用 `multi_judge_enabled: true` 时，多个裁判模型独立评估候选方案，并按 `majority`、`highest_score` 或 `unanimous` 策略选出胜出者。

### 11. 复合混合综合 (Composite AST/Block Merge)
启用 `composite_merge_enabled: true` 后，裁判会跨候选方案组合最佳模块：核心算法、健壮错误处理、完整类型与测试。

### 12. 智能动态预设路由与 LLM 分类器
未显式指定预设时，路由器通过关键词启发式或零样本路由模型 (`smart_routing_model`) 判断意图并选择最佳预设。

### 13. 实时费用计数器与流式遥测
每个候选完成后，实时向对话流推送累计 Token、USD 成本与心跳状态。

### 14. 成本预算护栏（Trim 与 Abort 模式）
`budget_guard_enabled` 与 `max_budget_usd` 防止意外支出；前置和运行期检查覆盖候选、多人裁判与下游综合（包含 `judge_criteria`）。`trim` 自动裁剪候选池，`abort` 在消耗 Token 前终止执行并保留候选与裁判的 Token 指标。

### 15. 温度梯度探索与逐候选温度
支持每个候选槽位单独设置 `slot.temperature`，以及 `temperature_gradient_enabled` 在候选间分布 0.2 → 0.9 的温度以提升架构多样性。

### 16. 多轮对话记忆与上下文裁剪
自动保留上一轮已综合的基线代码并裁剪中间噪声，控制多轮 Token 开销。

### 17. 自动基准测试与事后 PR 报告
`report_generation_enabled` 通过 `GET /dsh-moa/runs/:id/report` 生成 Markdown/JSON 报告。`POST /dsh-moa/benchmark` 会运行基线提案、所有配置的顾问槽位和真实裁判综合调用（不会自动判定通过），校验裁判输出并记录实际候选+裁判成本；没有配置的参考模型时 fail-closed，将 `maxCases` 限制在 1–20，且当活动预设设置 `benchmark_suite_enabled: false` 时返回 403。

### 18. 平滑降级与本地容灾恢复 (Local Fallback Resilience)
当 `local_fallback_enabled: true` 时，因网络中断、超时或速率限制（429/500）而失败的候选模型会自动使用配置的本地模型（Ollama / MiniPC）恢复。每个后备模型都拥有独立的超时执行配额与关联主 turn signal 的隔离取消控制器，防止云端超时耗尽本地恢复时间。同时严格检测终止错误与流中断，确保安全容灾且杜绝已取消 turn 的延迟文件提升。

### 19. 零 Token 本地预审语法网关 (Zero-Token Pre-Judge Syntax Filter)
在调用裁判模型之前，在本地解析所有候选方案的 Markdown 代码块，进行 JavaScript/TypeScript AST 语法校验、JSON 解析以及括号/引号匹配检查。检测到语法损坏的候选将被自动过滤或附带结构化语法错误注解，无需消耗模型 Token 即可杜绝语法缺陷代码流入最终裁决。通过 `local_preflight_check: true` 配置（默认开启）。

### 20. 语义共识提前退出机制 (Early Exit upon Semantic Consensus)
基于 Token 级 Sørensen-Dice 相似度算法比对归一化后的候选方案。当多个候选模型给出高度一致的代码方案（达到或超过 `early_exit_threshold` 阈值，默认 0.95）时，自动跳过高耗费的裁判综合评审阶段，直接将共识方案提升至项目，在大幅缩短响应延迟的同时节省多达 100% 的裁判 Token 支出。通过 `early_exit_consensus_enabled: true` 与 `early_exit_threshold: 0.95` 配置。

### 21. 动态共识阈值与裁判自适应升级 (Dynamic Consensus & Judge Escalation)
基于归一化 Sørensen-Dice 计算候选方案间的分歧度 (Disagreement Metric 0.0–1.0)。当候选分歧超过设定阈值 (`escalation_disagreement_threshold`，默认 0.40) 时，流水线自动触发升级策略：
- `auto_upgrade`: 自动将普通/快速裁判升级为指定的高阶旗舰裁判 (`escalation_judge` 或首选候补裁判)。
- `council_majority`: 组建 3 裁判多数席裁决团。
触发 `moa/judge-escalation` 事件并在实时流中呈现决策依据。

### 22. 单模型自洽性温度采样 (Self-Consistency Temperature Sampling)
专为仅配置单模型（如本地 Ollama/vLLM 或单一 API Key）的场景设计。开启后自动将单槽位扩展为 $N$ 个并行采样（分别采用 0.2、0.6、0.9 等递增温度与 `proposer`、`challenger`、`minimalist` 互补提示词），评估自洽一致性比率并进行全流程 MoA 综合聚合，触发 `moa/self-consistency-expand` 事件。

### 23. 基于项目清单的感知角色演化 (Stack-Aware Personas)
自动扫描工作区清单 (`package.json`, `Cargo.toml`, `pyproject.toml`, `go.mod`) 识别编程语言、框架与核心依赖，动态为各候选槽位分派互补的领域专家角色（如 React 渲染优化、TypeScript 严格类型安全、可访问性审查、FastAPI 异步架构），触发 `moa/stack-detected` 事件。通过 `stack_aware_personas_enabled: true` 配置。

### 24. 自学习开发者代码偏好元提示词 (Developer Preferences)
在 `$DSH_HOME/moa/preferences.json`（默认 `~/.dsh/moa/preferences.json`，支持 `DSH_HOME` / `DSH_STORAGE_DIR`）持久化存储团队编码规范与架构偏好，将启用的规则动态注入裁判评审阶段，使综合方案贴合开发者个人习惯（严格类型、函数不可变性、防御性错误边界）。提供 `GET/POST/DELETE /dsh-moa/preferences` REST 端点，通过 `developer_preferences_enabled: true` 开启。

### 25. 结果感知自动驾驶、`/moa --fix` 闭环修复、Hunk 工作台、可选隔离执行与 `moa_run` 工具
* **结果感知自动驾驶** — 每个完成的运行会在 `$DSH_HISTORY_DIR/moa-outcomes.jsonl`（默认 `~/.dsh/moa-outcomes.jsonl`）记录一条结果：Test Gate/self-healing 的客观判定、成本、延迟、候选与槽位数量。选择 `auto` 预设时，按 Elo 类别统计的实测结果会在成本/延迟加权后选择通过率最优的预设；需要在提示词类别中至少两个可用预设各达到 `outcome_autopilot_min_samples`（默认 3）个实测判定，否则完全回退到原有复杂度启发式。`GET /dsh-moa/outcomes` 与设置卡片会解释当前推荐；可通过 `outcome_autopilot_enabled: false` 关闭。
* **`/moa --fix` 闭环修复** — 接受提示词和/或失败测试/CI 日志（`/moa --fix [文本]`）。若未提供失败日志，会先运行可信测试命令作为基线（已通过则 no-op）。每次受限尝试在延迟模式下生成候选（不自动提升），对候选/综合工作区执行 Test Gate，选择最小通过 diff，在检查点保护下提升并重新验证工作区；若验证失败则通过 time-machine 或运行基线快照回滚后再重试。由 `fix_max_attempts`（默认 2，最大 4）、可选 `fix_budget_usd` 与 `fix_test_command`（回退顺序：`test_command`、`self_healing_command`、`npm test`）限制。结果包含尝试、成本、检查点与残留失败的结构化报告。
* **Hunk 级提升与三方合并工作台** — 提升前会把基线内容保存到 `.moa/<runId>/.base-snapshot/`。`GET /dsh-moa/runs/:id/workbench/hunks` 返回相对基线的候选变更片段；Workbench UI 可按文件选择片段，`POST /dsh-moa/runs/:id/workbench/promote-hunks` 只合并所选片段与当前工作区修改（保留不重叠的本地编辑）。发生冲突时返回 HTTP 409 及详情且不写入任何文件。需要保留候选工作区（`allow_candidate_override: true`）。
* **可选隔离执行后端** — `isolated_execution_backend: "none" | "auto" | "bwrap"`（默认 `none`）。`auto`/`bwrap` 会在 bubblewrap 中运行无 shell 的白名单测试命令（Node、npm、pytest/Python、Go、Cargo 等及 `&&` 链）与可选的运行时性能分析候选：`--unshare-all` 无网络、只读 `/usr`、全新 `/tmp`/`/proc`/`/dev`，仅候选目录可写。显式 `bwrap` 在 bubblewrap、用户命名空间或命令不可用时诚实返回 `skipped/unsupported`；`auto` 回退到既有 Node 权限沙箱。默认静态 profiler 与 Test Gate 行为保持不变。
* **`moa_run` Cordis 工具与 headless API** — 挂载 `@deepseek-ai/dsh-tools` 时注册类型化参数的 `moa_run` 工具（仅 `apply: false` 可并发）；`POST /dsh-moa/tool/run` 与 `GET /dsh-moa/tool/manifest` 为 CI 提供同一契约。输入：`prompt`、`preset`、`cwd`、`fix`、`failureOutput`、`maxFixAttempts`、`apply`。测试命令仅来自预设配置（`fix_test_command`/`test_command`/`package.json` 测试脚本），绝不接受 tool/API 参数；请求限频 1 秒。结构化 JSON 输出：`ok`、`mode`、`runId`、`preset`、`answer`、`winnerIndex`、`winnerModel`、`promotedFiles`、`applied`、`deferredPromotion`、`diff`、`testGate`、`fixReport`、`autoRoute`、`costUsd`、`tokens`、`durationMs`、`checkpoint`、`error`。继续执行 fail-closed 鉴权、工作区边界与预算限制；`apply: false` 保留延迟候选工作区而不写入。


* **0.3.6 安全加固** — Test Gate 拒绝外部符号链接与符号链接 `node_modules`，运行时 fence 规范化真实路径；hunk/patch 排除点文件与类密钥文件；隔离后端使用规范化只读挂载及 `prlimit` 限制（CPU/文件大小/描述符/进程/AS，`isolated_memory_mb` 默认 2048）并支持升级 SIGKILL；`moa_run`/`/dsh-moa/tool/run` 不接受 `testCommand` 或钩子且受 1 秒限频；设置页更新卡片在打开时加载实际安装版本，并仅在成功检查 registry 后显示 up to date；Test Gate 不再信任 `NVM_DIR` 扩展读取，runtime profiler 在临时根目录内校验字面量候选文件名。

### 6. Live Canvas 一键预览（可选）
若同一 profile 中安装了 `@goodandready/dsh-live-canvas`，`dsh-moa` 会将提升后的 HTML 文件推送到 Live Canvas 的 REST 契约（`POST /dsh-live-canvas/api/preview`，由同一 harness webServer 提供服务），并在回答中附上一键预览链接（`/dsh-live-canvas/sandbox/<id>`）。未安装该插件时此步骤静默跳过——日志无报错，也不会出现死链接。

## ⚡ 内置预设与候选用例角色

默认提供 14 个预设：`default`、`fast`、`auto`、`balanced`、`deep`、`deep-reasoning`、`code-review`、`security-audit`、`bug-hunter`、`refactor-cleanup`、`frontend-ui`、`deep-architect`、`math-logic`、`creative-brainstorm`。每个预设可在设置卡片中调整全部 `PresetSchema` 参数。

### 候选角色 (`role_persona`)
- **`minimalist`**：优先标准库、零外部依赖、最小实现面。
- **`robustness`**：防御式编码、边界校验、优雅降级与幂等操作。
- **`performance`**：降低算法复杂度、内存效率与零拷贝操作。
- **`tester`**：测试驱动、高分支覆盖与明确的断言设计。
- **`general`**：均衡的标准工程方法。

## 🤝 第二轮同行评审（Consilium）与语法自动修复关卡

- 启用 `peer_critique_enabled: true` 后，每个候选会收到同行方案并提交改进版本，再由裁判评估。
- JS/MJS 与 JSON 语法预检会自动标记语法错误并转交裁判修复。
- 启用 `allow_candidate_override: true` 会保留 `.moa/<runId>/candidate-N/` 沙箱，可随时通过 `/moa promote <runId> <candidateIndex>` 或 UI 按钮提升任意候选。

---

## 📦 安装

在 DeepSeek Harness Web 配置文件中安装：

```bash
dsh plugin --profile web add @goodandready/dsh-moa
```

重启 DeepSeek Harness 实例并刷新浏览器页面。

---

## ⚙️ 配置 (`settings.yaml`)

可在 `settings.yaml` 中配置预设与模型管道，或通过 Web UI 设置面板（设置 → 插件 → Mixture of Agents）进行调整：

```yaml
# settings.yaml
dsh-moa:
  enabled: true
  default_preset: "default"
  prices:
    "my-provider/my-model":
      input: 0.20
      output: 0.80
    "ollama/*":
      input: 0
      output: 0
  presets:
    - name: default
      ask_clarifying_questions: true
      reference_models:
        - provider: "your-fast-provider"
          model: "your-creative-model"
        - provider: "your-fast-provider"
          model: "your-balanced-model"
      aggregator:
        provider: "your-reasoning-provider"
        model: "your-judge-model"
      reference_temperature: 0.6
      aggregator_temperature: 0.4
      max_tokens: 4096
      judge_criteria: ""
    - name: fast
      ask_clarifying_questions: false
      reference_models:
        - provider: "your-fast-provider"
          model: "your-fast-model"
      aggregator:
        provider: "your-fast-provider"
        model: "your-fast-model"
```

### 配置项说明

| 参数 | 类型 | 默认值 | 说明 |
|:---|:---|:---|:---|
| `enabled` | `boolean` | `true` | `/moa` 命令、回合路由与 `POST /dsh-moa/run` 的总开关（可在设置卡片中切换） |
| `default_preset` | `string` | `"default"` | 输入 `/moa <prompt>` 且未显式指定预设时调用的预设 |
| `presets` | `array` | `[...]` | 命名预设列表；通过 `/moa <name> <prompt>` 或 `/moa --preset=<name> <prompt>` 选择 |
| `presets[].reference_models` | `array` | `[...]` | 并行提案阶段并发调用的顾问模型列表 |
| `presets[].aggregator` | `object` | `{...}` | 负责综合评审、代码审查与裁决胜出者的裁判模型 |
| `presets[].ask_clarifying_questions` | `boolean` | `true` | 针对宽泛需求合成澄清问卷（预设级别开关） |
| `presets[].local_preflight_check` | `boolean` | `true` | 在裁判评审前本地验证候选代码块的 AST、JSON 与括号平衡（零 Token 消耗） |
| `presets[].early_exit_consensus_enabled` | `boolean` | `false` | 当候选方案达成高语义共识时跳过裁判评审并直接提升获胜方案 |
| `presets[].early_exit_threshold` | `number` | `0.95` | 触发语义共识提前退出的 Token 相似度阈值（0.50 至 1.00） |
| `presets[].curator_synthesis` | `boolean` | `false` | 策展人模式：按反模式评分标准提取各候选优点并交给组装模型 |
| `presets[].stream_aggregator` | `boolean` | `true` | 实时流式输出裁判/聚合器 Token |
| `presets[].quorum_enabled` | `boolean` | `false` | 达到 60% 候选响应后继续综合，避免被慢候选拖住 |
| `presets[].grace_period_sec` | `number` | `10` | 达到法定人数后等待剩余候选的宽限秒数 |
| `presets[].aggregator_fallbacks` | `array` | `[]` | 主聚合器瞬时失败时依次尝试的后备裁判模型 |
| `presets[].blind_evaluation` | `boolean` | `false` | 对裁判隐藏候选模型名称以减少品牌偏见 |
| `presets[].reference_timeout_sec` | `number` | `60` | 每个候选模型的执行超时（秒） |
| `presets[].aggregator_timeout_sec` | `number` | `180` | 裁判综合超时（秒） |
| `presets[].reference_temperature` / `.aggregator_temperature` | `number` | `0.6` / `0.4` | 顾问与裁判的采样温度 |
| `presets[].max_tokens` | `number` | `4096` | 每次模型调用的最大输出 Token 数 |
| `presets[].judge_criteria` | `string` | `""` | 传给裁判的可选附加评审准则 |
| `prices` | `map` | `{}` | 自定义美元/百万 Token 费率（`"provider/model"`、`"provider/*"`、`"*"`），用于成本估算 |
| `pr_review_bot_enabled` | `boolean` | `false` | Gitea PR 审查机器人顶层开关（可在设置卡片控制） |
| `pr_review_gitea_url` | `string` | `""` | PR 审查机器人的 Gitea URL（顶层；`GET /dsh-moa/presets` 不返回） |
| `pr_review_gitea_token` | `string` | `""` | Gitea API Token（顶层密钥；仅后端使用） |
| `pr_review_webhook_secret` | `string` | `""` | 校验 `POST /dsh-moa/webhook/pr` 的 HMAC 密钥（顶层） |
| `pr_review_strict_blocking` | `boolean` | `false` | 审查失败时严格阻断（顶层） |
| `pr_review_allowed_repos` | `string` | `""` | 允许的 `owner/repo` 列表（逗号/换行分隔）；为空时 fail-closed（顶层） |
| `presets[].enable_ecosystem_context` / `.sync_with_memory_brain` | `boolean` | `true` | 预设级生态/上下文集成（非顶层配置） |
| `presets[].benchmark_suite_enabled` | `boolean` | `true` | 是否允许该预设调用 `POST /dsh-moa/benchmark`；`benchmark_max_cases` 默认 5，`benchmark_eval_timeout_sec` 默认 30 |
| `presets[].multi_column_stream_enabled` / `.ast_heatmap_enabled` | `boolean` | `true` | 流式与 AST 热力图端点开关（关闭时返回 403） |
| `presets[].outcome_autopilot_enabled` / `.outcome_autopilot_min_samples` | `boolean` / `number` | `true` / `3` | 基于实测判定的结果感知 `auto` 路由开关/每个竞争预设所需最小样本数 |
| `presets[].isolated_execution_backend` / `.isolated_memory_mb` | `string` / `number` | `"none"` / `2048` | 可选 Test Gate/运行时 profiler 隔离：`none`、`auto`（回退 Node 权限）或显式 `bwrap`（不可用时 skipped/unsupported）；`prlimit --as` 内存上限（MiB，0 为禁用） |
| `presets[].fix_max_attempts` / `.fix_budget_usd` / `.fix_test_command` | `number` / `number` / `string` | `2` / `0` / `""` | `/moa --fix` 最大尝试次数（4 上限）、可选 USD 预算（0 为无限）与可信测试命令覆盖 |

> **隐私提示：** 在增量修改模式下，可读的项目文件（最多约 1.6 万字符；`.env*` 等点文件已被排除）会随提示词发送给所配置的候选模型与裁判模型。请勿在非点文件中包含密钥的项目里运行 `/moa`。

---

## 📊 REST API 端点

> **认证与访问控制**：浏览器/本地 HTTP API 端点通过 DeepSeek Harness 连接服务 (`ctx.connection.requestRejection`) 与 loopback Host 校验实现 fail-closed 认证。带有非 loopback 地址的 forwarded/proxied 请求除非被连接服务明确验证，否则一律拒绝；cookie 名称匹配或存在本身绝不被视为认证 (#405)。写操作还需要 loopback 来源与 CSRF (`sec-fetch-site`) 校验。Gitea webhook `POST /dsh-moa/webhook/pr` 有意不依赖浏览器会话认证：它要求有效 HMAC 签名与显式非空 `pr_review_allowed_repos` 白名单，否则 fail-closed。提升后预览读取、swarm 文件写入、工作区扫描与语义缓存清理均校验路径 containment 并拒绝符号链接逃逸；一键更新器在启动 DSH CLI 前校验精确包名/版本、profile 名与 HTTPS registry，并将 lockfile PID 限制为安全整数。

| 端点 | 方法 | 说明 |
|:---|:---|:---|
| `/dsh-moa/status` | `GET` | 供设置卡片状态徽章使用的健康/启用与价格表新鲜度快照 |
| `/dsh-moa/health` | `GET` | 专用健康检查端点，报告 `healthy`/`degraded` 状态与价格表更新错误 |
| `/dsh-moa/presets` | `GET` | 返回预设、默认预设与非敏感 `prReview` 标记（仅配置布尔值；绝不返回 Token/密钥） |
| `/dsh-moa/presets` | `POST` | 经 schema 校验后替换预设/默认预设/enabled，并应用顶层 `pr_review_*` 键（非法载荷返回 400） |
| `/dsh-moa/models` | `GET` | 列出可用于候选/裁判槽位的模型 |
| `/dsh-moa/history?limit=20&offset=0` | `GET` | 返回近期运行记录（含候选、胜出者、Token 与成本） |
| `/dsh-moa/leaderboard` | `GET` | 计算模型胜率排行榜与平均执行成本 |
| `/dsh-moa/runs/<id>` | `GET` | 按 id 返回单条运行记录 |
| `/dsh-moa/run` | `POST` | 通过 HTTP 运行完整 MoA 管线（`enabled: false` 时返回 400） |
| `/dsh-moa/diff` | `GET` | 计算候选运行结果或综合输出的行级别差异（支持按 runId 解析工作区） |
| `/dsh-moa/promote` | `POST` | 手动将候选工作区文件提升到项目根目录（`candidate` 索引或 `'workbench-glue'`，带时间机器快照） |
| `/dsh-moa/benchmark` | `POST` | 运行基线+顾问+真实裁判基准（预设禁用时 403，遵守超时并限制用例数） |
| `/dsh-moa/webhook/pr` | `POST` | Gitea PR 审查 webhook：HMAC 认证，要求非空 `pr_review_allowed_repos` 与有效仓库/PR 编号 |
| `/dsh-moa/stream/:id` | `GET` | SSE 多候选并行生成流 (#295)；预设关闭 `multi_column_stream_enabled` 时 403 |
| `/dsh-moa/ast-heatmap` | `POST` | AST 多候选共识评分与争议块解析 (#297)；预设关闭 `ast_heatmap_enabled` 时 403 |
| `/dsh-moa/cache` | `GET` | 返回语义缓存统计信息、命中次数与节省 Token 指标 |
| `/dsh-moa/cache` | `POST` | 清除语义缓存条目，支持 olderThanMs 过滤 |
| `/api/dsh-moa/update` | `POST` | 从 npm 一键更新插件，带安全写入源校验 |
| `/dsh-moa/outcomes` | `GET` | 结果账本摘要、最近实测判定及可解释的 `auto` 推荐 |
| `/dsh-moa/runs/:id/workbench/hunks` | `GET` | 相对运行基线快照的候选变更片段（`candidate`，可选 `file`） |
| `/dsh-moa/runs/:id/workbench/promote-hunks` | `POST` | 对所选片段执行三方合并并提升；冲突返回 409 详情且不写入 |
| `/dsh-moa/tool/run` | `POST` | 面向 CI/headless 的结构化 `moa_run` 契约（共识或闭环修复） |
| `/dsh-moa/tool/manifest` | `GET` | `moa_run` 名称、描述与类型化参数 schema |

---

## 🧪 测试

运行自动化测试套件：

```bash
npm test
```

该命令运行客户端构建一致性检查、包卫生检查、ESLint 与 Node 测试套件（730+ 项测试）。

---

## 🛠️ 内部工具与开发

- `npm test`：客户端构建一致性、包卫生、ESLint 与 Node 测试。
- `npm run lint`：对服务端、客户端、测试与脚本运行 ESLint。
- `./deploy.sh`：本地基础设施验证脚本（包大小、`package.json`/`cordis.patch.yml`/`client.js` 身份一致性、测试），不包含在发布的 npm 包中。

---

## 📄 许可证

MIT © [GooDAnDReaDY](https://github.com/GooDAnDReaDY)
