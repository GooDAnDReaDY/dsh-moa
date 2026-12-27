# 📦 @goodandready/dsh-moa

<div align="center">

<h3>Mixture of Agents (MoA) Multi-Model Collaboration & Synthesis Engine for DeepSeek Harness</h3>

<p align="center">
  <a href="https://www.npmjs.com/package/@goodandready/dsh-moa"><img src="https://img.shields.io/npm/v/@goodandready/dsh-moa.svg?style=for-the-badge&color=6366f1&labelColor=1e1b4b" alt="npm version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/GooDAnDReaDY/dsh-moa.svg?style=for-the-badge&color=10b981&labelColor=064e3b" alt="license"></a>
  <a href="https://github.com/topics/dsh-plugin"><img src="https://img.shields.io/badge/DSH-Plugin-8b5cf6.svg?style=for-the-badge&labelColor=2e1065" alt="DSH Plugin"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/Node-20%2B-f59e0b.svg?style=for-the-badge&labelColor=451a03" alt="Node version"></a>
</p>

<p align="center">
  <a href="https://goodandready.app/"><img src="https://img.shields.io/badge/All_Author_Projects-goodandready.app-ff4500.svg?style=for-the-badge&logo=rocket&logoColor=white&labelColor=1a1a2e" alt="GoodAndReady Showcase"></a>
</p>

<p align="center">
  <a href="README.md"><b>🇬🇧 English</b></a> •
  <a href="README.ru.md"><b>🇷🇺 Русский</b></a> •
  <a href="README.zh.md"><b>🇨🇳 中文说明</b></a>
</p>

<table align="center">
  <tr>
    <td align="center">
      ⭐ <strong>If you like this plugin, please star it on GitHub</strong> — it shows me that the plugin is useful to you and motivates me to keep developing it.
      <br><br>
      🐛 <strong>If you find a bug or would like to request a feature</strong>, open a GitHub issue in any language — I will review your proposal and implement useful suggestions in a future plugin version.
    </td>
  </tr>
</table>

</div>

---

## Requirements

- DeepSeek Harness (DSH) **`>=0.1.7-rc.2 <0.4.0-0 || >=0.3.0-alpha.1 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0`**
- Node.js **20+**
- A DSH `web` profile — the settings card, `/moa` composer trigger and MoA WebUI surfaces run in the browser half

## ⚡ Overview & The Problem

Single-model AI generation often suffers from blind spots, single-perspective biases, hallucinated architectural choices, and inconsistent code quality on challenging engineering tasks. When prompted with ambiguous or complex specifications, a single model may make premature assumptions and produce monolithic, unvetted implementations.

**`@goodandready/dsh-moa`** brings the **Mixture of Agents (MoA)** architecture natively to DeepSeek Harness via the `/moa` slash command:

1. **Adaptive Clarification Questionnaire**: For broad or underspecified prompts, advisor models formulate clarifying options and the judge synthesizes a structured 2–4 question questionnaire before generating code.
2. **Parallel Proposers Fan-Out & Workspace Isolation**: Multiple independent models evaluate the prompt concurrently. Each candidate's proposed files are written to isolated per-run disk sandboxes (`.moa/<runId>/candidate-N/`), avoiding cross-pollution and cross-run collisions.
3. **Frontier Judge Evaluation & File Promotion**: A flagship reasoning model critically benchmarks all proposals, selects the winning candidate via machine markers (`WINNER_CANDIDATE_INDEX: N`), and promotes the winner's files directly into the project root directory.
4. **Token-Saving Chat Summarization**: Replaces massive code dumps in chat bubbles with compact file listings and clean architectural summaries.
5. **One-Shot Session Model Restoration**: Executes cleanly as a one-shot turn modifier, automatically reverting back to the user's primary session model immediately after completion.
6. **Dynamic Model Pricing Catalog & Token Estimation**: Real-time rate resolution for 300+ models fetched automatically in the background from OpenRouter's public catalog (cached locally in `~/.dsh/storages/dsh-moa-catalog.json` for 24h), plus support for direct vendor rates and custom `prices` overrides in `settings.yaml`.
7. **Refinement Mode (Incremental Edits)**: Automatically detects existing codebase context to generate precise delta modifications instead of destructive full-file rewrites.
8. **Fast Mode & Custom Judge Criteria**: Ultra-fast single-model preset for quick tasks and customizable evaluation guidelines for the judge.
9. **Run History & Win-Rate Leaderboard**: Persistent logging of every run kind (synthesis, fast mode, questionnaire) with built-in REST endpoints (`/dsh-moa/history`, `/dsh-moa/leaderboard`, `/dsh-moa/runs/<id>`).
10. **Live Canvas 1-Click Preview (optional)**: when the `@goodandready/dsh-live-canvas` plugin is installed in the same profile, the promoted HTML is pushed to its sandbox and the MoA answer carries a one-click preview link; without it the step is skipped silently.
11. **Interactive Workbench (File Scoring 1–10, User Pick & Mix, Top-Model Glue & Judge Re-Check)**: Judge scores each candidate file (1–10) with pros and cons. Users can mix and match files across proposals in the WebUI. The turn's top-performing reference model harmonizes cross-file imports and contracts, followed by a final judge re-audit before promotion. Companion integration with [`dsh-time-machine`](https://github.com/goodandready/dsh-time-machine) for safe pre-promotion rollback checkpoints.
12. **Adversarial White-Hat Security Fuzzing Gate (#302)**: Red Team security audit scanning candidate code for SQLi, XSS, Command Injection, Path Traversal, ReDoS, and Prototype Pollution with blocking `SECURITY_VETO`.
13. **Chain-of-Verification (CoVe) Fact-Checking Gate for Code (#314)**: Independent pre-judge verification formulating factual API questions, validating modules and functions against standard library and project manifests to eliminate hallucinated methods.
14. **Static Entrypoint Analyzer Gate (#315)**: Validates candidate entrypoint declarations statically. Runtime execution of untrusted candidate code is intentionally disabled (no `node:vm`/eval), and the gate reports a skipped static-only result instead of fabricated ops/sec or heap metrics (#405).
15. **Mutation Testing Gate for Candidate Tests (#316)**: Injects AST-level fault mutations to compute Mutation Score (killed vs survived mutants), weeding out tautological assertions and fake test suites.
16. **Hybrid Private Edge MoA & Cloud Judge Sanitizer (#306)**: Preserves confidentiality with local edge proposers on MiniPC while scrubbing absolute paths, internal IPs, and API secrets before external Cloud Judge arbitration.
17. **Heterogeneous Speculative Decoding (#317)**: High-throughput local edge draft coupled with single-pass cloud model verification, slashing response latency by 2-3x.
18. **Cost/Quality Pareto Frontier Slider (#307)**: Interactive trade-off slider mapping cost vs quality along the Pareto Frontier with real-time turn cost & latency estimation.
19. **Hard Token Budget Guard (#319)**: Pre-flight financial cost ceiling with dynamic auto-scaling of cloud models to local edge to guarantee turn budgets.

---

## 🏗️ Architecture

```mermaid
graph TD
    subgraph Input ["User Interaction (Chat Composer)"]
        Cmd["Slash Command: /moa [preset] &lt;prompt&gt;"]
        Gate{"Ambiguity Check & Questionnaire"}
        QModal["Interactive Clarifying Questions<br/>(Options & Write-in responses)"]
    end

    subgraph Proposers ["Parallel Proposer Layer (Advisors)"]
        P1["Proposer Model 1<br/>(Creative Approach)"]
        P2["Proposer Model 2<br/>(Alternative Design)"]
        P3["Proposer Model 3<br/>(Performant Strategy)"]
        WS1[".moa/<runId>/candidate-1/<br/>(Isolated Files)"]
        WS2[".moa/<runId>/candidate-2/<br/>(Isolated Files)"]
        WS3[".moa/<runId>/candidate-3/<br/>(Isolated Files)"]
    end

    subgraph Judge ["Synthesis & Promotion Layer"]
        Aggregator["Frontier Judge Model<br/>(Cross-Evaluation & Code Critique)"]
        WinnerMarker{"WINNER_CANDIDATE_INDEX"}
        Promote["Promote Winner Files<br/>(Move to project root & cleanup sandboxes)"]
        Summary["Token-Saving Summary<br/>(File overview & architecture highlights)"]
    end

    Cmd --> Gate
    Gate -->|Broad/Underspecified| QModal
    QModal -->|User Answers| P1 & P2 & P3
    Gate -->|Explicit/Detailed| P1 & P2 & P3
    P1 --> WS1
    P2 --> WS2
    P3 --> WS3
    WS1 & WS2 & WS3 --> Aggregator
    Aggregator --> WinnerMarker
    WinnerMarker --> Promote
    Promote --> Summary
```

---

## ✨ Features & Capabilities

### 1. Slash Command (`/moa`) & Autocompletion
Integrated directly into the DeepSeek Harness composer via client input triggers. Typing `/moa` shows presets and instant autocompletion:

```text
/moa build a real-time reactive dashboard with charts and websocket updates
```

Or target a specific named preset:

```text
/moa code-review audit the auth middleware and security boundaries
```

The flag form is equivalent:

```text
/moa --preset=deep-reasoning solve this math problem step by step
```

Or promote a candidate solution directly (by candidate index or runId + candidate index):

```text
/moa promote 2
/moa promote <runId> 2
```

Closed-loop repair for failing tests/CI:

```text
/moa --fix
/moa --fix <failure log or repair instructions>
```

### 2. Adaptive Questionnaire Gate
When prompts are open-ended or lack architectural specifications (e.g. *"build a calculator app"*), advisor models detect ambiguities and formulate focused clarifying questions (e.g., UI style, persistence backend, framework choice) before generating code.

### 3. Parallel Fan-Out with Live Heartbeats
* Proposers query concurrently with live heartbeat progress badges (`⏳ [3s] Processing...`, per-model completion status).
* Bulky system prompts and tool schemas are cleanly stripped from advisor contexts, eliminating "missing tools" refusals and token bloat.

### 4. Disk-Level Candidate Isolation & Promotion
Unlike standard chat-only MoA, `dsh-moa` isolates file generation onto the filesystem:
* Each run gets its own `.moa/<runId>/` root; proposers generate files into candidate subdirectories (`candidate-1/`, `candidate-2/`, etc.) so cleanup never removes other runs.
* The Judge compares implementations and selects the optimal solution with `WINNER_CANDIDATE_INDEX: N`.
* The winner's files are promoted to the workspace root, and temporary candidate directories are pruned automatically.

### 5. Native Settings Card & Presets
Configure your models in `Settings → Plugins → Mixture of Agents`:
* Set custom Proposer models (e.g., fast generative models for diverse ideas).
* Set the Aggregator / Judge model (e.g., deep reasoning models for rigorous critique).
* Configure named presets (`default`, `fast`, `deep-reasoning`), judge criteria and temperatures.
* Enable or disable MoA and see the real host status chip; the telemetry grid shows total runs and average run cost.

### 7. Candidate Diff Viewer
Inspect line-by-line differences between candidate proposals and the curator's synthesized deliverable directly in the UI. Features file selection, delta line highlights (added, removed, same), and unified diff rendering via a zero-dependency in-memory LCS algorithm.

### 8. Pre-Promotion Git Checkpoints (`dsh-time-machine`)
Before promoting any winning candidate files over the workspace root, `dsh-moa` invokes the local `dsh-time-machine` service to create a shadow Git checkpoint (`moa-pre-promotion: candidate-N`). If `dsh-time-machine` is absent or unreachable, file promotion is blocked (fail-closed) to protect uncheckpointed workspace files against unintended overwrites (override with `force: true` only when automated checkpoints are explicitly unneeded).

### 9. Automated Test Execution Gate
When `test_gate_enabled: true` and `test_command` (e.g. `npm test` or `pytest`) are configured, candidate code is executed under the Node.js native permission model (`--permission`) and runtime fence (`lib/moa-sandbox.js`). Child process creation is always denied (`--allow-child-process` is never passed, #260). For `npm test` / `pnpm test` / `yarn test`, the command is resolved from the trusted workspace `package.json`; a candidate-created manifest cannot override the trusted test script. If the trusted workspace has no package manifest, a candidate manifest may run only when its script is a plain `node ...` invocation with safe literal arguments, spawned directly with `shell: false`. Generated candidate commands and paths are validated against traversal outside the execution/candidate directories, and hard timeouts terminate the child and settle with exit code 124. The judge receives concrete outcomes, durations, and output logs; custom `test_command` values remain trusted operator configuration.

### 10. Multi-Judge Panel & Consensus Voting
When `multi_judge_enabled: true`, candidate solutions are independently evaluated by a panel of judge models. Winner selection supports `majority`, `highest_score`, or `unanimous` consensus strategies.

### 11. Composite Hybrid Synthesis (AST / Block Merge)
When `composite_merge_enabled: true`, the aggregator assembles a modular hybrid: combining the strongest core logic from one model, robust error handling from another, and complete types/tests from a third.

### 12. Smart Dynamic Preset Router & LLM Classifier
When invoking `/moa` without explicit preset flags, the router classifies prompt intent using keyword heuristics or a zero-shot router model (`smart_routing_model`) to automatically select the optimal preset.

### 13. Real-Time Live Cost Counter & Streaming Ticker
As each candidate completes, live token counts and USD costs are streamed directly into the chat based on catalog pricing and vendor rates.

### 14. Cost Budget Guardrails (Trim & Abort Modes)
`budget_guard_enabled` and `max_budget_usd` guard against accidental spend. Upfront and runtime phase guards account for candidate generation, multi-judge panel voting, and downstream synthesis prompt overhead including custom evaluation criteria (`judge_criteria`). Mode `trim` automatically reduces the candidate pool to fit the budget, while `abort` cancels execution before token consumption. In abort payloads, all panel and candidate token metrics are fully preserved.

### 15. Temperature Gradient Exploration & Per-Candidate Temperature
Supports individual candidate temperatures (`slot.temperature`) and `temperature_gradient_enabled` to distribute temperatures (0.2 → 0.9) across candidates for maximum architectural diversity.

### 16. Multi-Turn Conversation Memory & Context Pruning
Seamlessly retains synthesized baseline code from prior turns while pruning intermediate noise to keep token overhead low.

### 17. Automated Benchmark & Post-Mortem PR Reports
`report_generation_enabled` generates comprehensive Markdown & JSON reports detailing candidate metrics, agreement scores, test gate results, and cost breakdowns via `GET /dsh-moa/runs/:id/report`. The `POST /dsh-moa/benchmark` endpoint runs a baseline proposal, all configured proposer slots, and a real judge synthesis call (never an automatic pass), validates the judge output, and records actual candidate + judge token costs. It fails closed when no configured reference model is present, clamps `maxCases` to 1–20, and returns 403 when the active preset sets `benchmark_suite_enabled: false`.

### 18. Graceful Degradation & Local Fallback Resilience
When `local_fallback_enabled: true`, candidates that fail due to network outages, timeouts, or rate limits (429/500) automatically recover using configured local models (Ollama / MiniPC). Each fallback model operates with an independent execution budget and an isolated controller linked to the parent turn signal, preventing cloud timeouts from starving fallback models. Additionally, terminal errors and aborted streams are strictly classified, ensuring reliable error propagation and failover.

### 19. Zero-Token Local Pre-Judge Syntax Filter
Validates markdown code blocks across all candidate outputs locally using JavaScript/TypeScript AST checking, JSON parsing, and bracket/quote balance verification before calling the Judge LLM. When malformed candidates are detected, they are automatically disqualified or annotated with structured syntax error reports, saving judge tokens and preventing syntax errors from propagating. Configured via `local_preflight_check: true` (enabled by default).

### 20. Early Exit upon Semantic Consensus
Compares normalized candidate proposals using token-level Sørensen-Dice similarity. When models arrive at identical or near-identical solutions (meeting or exceeding `early_exit_threshold`, default: `0.95`), the expensive Judge synthesis phase is automatically bypassed. The consensus solution is promoted directly to the workspace, saving up to 100% of judge token costs while accelerating pipeline latency. Configured via `early_exit_consensus_enabled: true` and `early_exit_threshold: 0.95`.

### 21. Dynamic Consensus Threshold & Multi-Judge Escalation
Evaluates pairwise candidate solution divergence (Disagreement Metric, 0.0–1.0) using normalized Sørensen-Dice similarity. When candidate consensus is weak (disagreement meets or exceeds `escalation_disagreement_threshold`, default: `0.40`), the pipeline automatically escalates:
- `auto_upgrade`: Upgrades from a lightweight or fast aggregator to a designated flagship senior judge (`escalation_judge` or first senior fallback judge).
- `council_majority`: Convenes a 3-judge panel with majority consensus voting.
Dispatches `moa/judge-escalation` Cordis events and displays escalation decisions in live stream telemetry. Configured via `escalation_policy: 'single' | 'auto_upgrade' | 'council_majority'`, `escalation_disagreement_threshold: 0.40`, and `escalation_judge`.

### 22. Self-Consistency Temperature Sampling for Single Models
Allows single-model configurations (such as a local Ollama/vLLM instance or a single API key) to leverage Mixture-of-Agents diversity. When enabled on a preset with 1 model slot, the runner expands it into $N$ parallel candidate streams with distinct temperatures (e.g. 0.2, 0.6, 0.9) and complementary personas (`proposer`, `challenger`, `minimalist`), calculates agreement ratio, and performs full MoA consensus synthesis. Dispatches `moa/self-consistency-expand` Cordis events. Configured via `self_consistency_enabled: true`, `self_consistency_samples: 3`, and `self_consistency_temperatures: [0.2, 0.6, 0.9]`.

### 23. Stack-Aware Dynamic Persona Evolution
Scans project manifests (`package.json`, `Cargo.toml`, `pyproject.toml`, `requirements.txt`, `go.mod`) to detect languages, frameworks, and libraries. Automatically specializes candidate proposers into domain-specific roles (e.g. React Optimization, TypeScript Safety, Accessibility, FastAPI Async) to maximize hypothesis diversity. Emits `moa/stack-detected` Cordis events. Configured via `stack_aware_personas_enabled: true`.

### 24. Self-Learning Developer Preferences Metaprompt
Maintains a persistent profile of developer coding principles and architectural preferences in `$DSH_HOME/moa/preferences.json` (default `~/.dsh/moa/preferences.json`; `DSH_HOME` / `DSH_STORAGE_DIR` are respected). Injects active principles into the Judge prompt to bias consensus toward team standards (strict typing, functional immutability, error boundaries). Manageable via `GET/POST/DELETE /dsh-moa/preferences` REST endpoints and preset toggle `developer_preferences_enabled: true`.

### 25. Outcome-Aware Autopilot, Closed-Loop Repair, Hunk Workbench, Isolated Execution & `moa_run` Tool
* **Outcome-aware autopilot** — every completed run records an outcome row in `$DSH_HISTORY_DIR/moa-outcomes.jsonl` (default `~/.dsh/moa-outcomes.jsonl`): objective Test Gate / self-healing verdict, cost, latency, candidate and slot counts. When the `auto` preset is selected, measured per-Elo-category outcomes choose the preset with the best pass rate adjusted for cost and latency. It requires `outcome_autopilot_min_samples` (default 3) measured verdicts for at least two available presets in the prompt's category; otherwise the existing complexity heuristic is used unchanged. `GET /dsh-moa/outcomes` and the Settings card explain the current recommendation; disable with `outcome_autopilot_enabled: false`.
* **`/moa --fix` closed-loop repair** — accepts a prompt and/or failing test/CI log (`/moa --fix [text]`). With no failure log, the trusted test command runs as a baseline (already passing → no-op). Each bounded attempt generates candidates in deferred mode (no automatic promotion), runs the Test Gate on candidate/synthesis workspaces, selects the smallest passing diff, promotes it behind a checkpoint, re-verifies the workspace, and rolls back through time-machine or the run base snapshot before retrying. Bounded by `fix_max_attempts` (default 2, max 4), optional `fix_budget_usd`, and `fix_test_command` (falls back to `test_command`, `self_healing_command`, then `npm test`). The result includes a structured report of attempts, cost, checkpoint and residual failure.
* **Hunk-level promotion & three-way merge Workbench** — promotion captures base content in `.moa/<runId>/.base-snapshot/`. `GET /dsh-moa/runs/:id/workbench/hunks` returns candidate hunks relative to that base; the Workbench UI allows selecting individual hunks per file, and `POST /dsh-moa/runs/:id/workbench/promote-hunks` merges only selected hunks with current workspace edits (non-overlapping local changes preserved). Conflicts return HTTP 409 with details and write nothing. Requires retained candidate workspaces (`allow_candidate_override: true`).
* **Opt-in isolated execution backend** — `isolated_execution_backend: "none" | "auto" | "bwrap"` (default `none`). `auto`/`bwrap` runs shell-free allowlisted test commands (Node, npm, pytest/Python, Go, Cargo, … plus `&&` chains) and opt-in runtime-profiler candidates inside bubblewrap with `--unshare-all` (no network), read-only `/usr`, fresh `/tmp`/`/proc`/`/dev`, and only the candidate directory writable. Explicit `bwrap` reports an honest skipped/unsupported result when bubblewrap, user namespaces or the command are unavailable; `auto` falls back to the existing Node permission sandbox. Default static profiler and Test Gate behavior stay unchanged.
* **`moa_run` Cordis tool & headless API** — when `@deepseek-ai/dsh-tools` is mounted, the plugin registers `moa_run` with typed parameters/output and `isConcurrencySafe` only for `apply: false`. `POST /dsh-moa/tool/run` and `GET /dsh-moa/tool/manifest` expose the same contract for CI. Input: `prompt`, `preset`, `cwd`, `fix`, `failureOutput`, `maxFixAttempts`, `apply`. Test commands come only from preset configuration (`fix_test_command`/`test_command`/package.json test script), never from tool/API arguments. Requests are rate-limited (1s). Structured JSON output: `ok`, `mode`, `runId`, `preset`, `answer`, `winnerIndex`, `winnerModel`, `promotedFiles`, `applied`, `deferredPromotion`, `diff`, `testGate`, `fixReport`, `autoRoute`, `costUsd`, `tokens`, `durationMs`, `checkpoint`, `error`. Fail-closed auth, workspace boundary and budget checks apply; `apply: false` keeps deferred candidate workspaces instead of writing.


* **0.3.6 hardening** — Test Gate rejects external symlinks/symlinked `node_modules` and canonicalizes paths in the runtime fence; hunk/patch output excludes dotfiles and secret-like paths; isolated backend uses canonical read-only mounts plus `prlimit` caps (CPU/fsize/nofds/procs/AS, `isolated_memory_mb`, default 2048) and SIGKILL escalation; `moa_run`/`/dsh-moa/tool/run` never accept `testCommand` or hooks and are rate-limited; the settings updater card loads the real installed version on mount and shows up to date only after a successful registry check; Test Gate no longer trusts `NVM_DIR` to widen reads and the runtime profiler contains its literal candidate filename inside its temp root.

### 6. Live Canvas 1-Click Preview (optional)
If `@goodandready/dsh-live-canvas` is installed in the same profile, `dsh-moa` pushes the promoted HTML file to the Live Canvas REST contract (`POST /dsh-live-canvas/api/preview`, served by the same harness webServer) and appends a one-click preview link (`/dsh-live-canvas/sandbox/<id>`) to the answer. Without the plugin the step is skipped silently — no errors in the log, no dead links.

---

## 🖼️ Visual verification

![dsh-moa visual verification](media/visual-verification.png)

## 📦 Installation

Install into your DeepSeek Harness web profile:

```bash
dsh plugin --profile web add @goodandready/dsh-moa
```

Restart your DeepSeek Harness instance and refresh the browser.

---

## ⚡ Built-in Presets & Candidate Personas

Fourteen presets ship by default. `auto` escalates to fast/balanced/deep by measured task complexity (#389). **Smart Routing** classifies the prompt (keywords or an optional LLM router) and selects one of these presets automatically:

| Preset Name | Purpose | Default Aggregator | Clarifying Questions | Token Budget |
| :--- | :--- | :--- | :---: | :---: |
| `default` | Balanced multi-model generation | `<provider>:<model>` | On | 4096 |
| `fast` | Single-candidate Fast Mode for quick tasks | `<provider>:<model>` | Off | 4096 |
| `auto` | Complexity-driven escalation to fast/balanced/deep | `<provider>:<model>` | On | auto |
| `balanced` | Two candidates + judge, peer critique off by measurement | `<provider>:<model>` | On | 4096 |
| `deep` | Three candidates + security gate for hard multi-part problems | `<provider>:<model>` | On | 8192 |
| `deep-reasoning` | Architect + critic pair for hard problems | `<provider>:<model>` | On | 8192 |
| `code-review` | Peer-reviewed code review with blind evaluation | `<provider>:<model>` | On | 4096 |
| `security-audit` | Zero-trust threat analysis with security gate | `<provider>:<model>` | On | 4096 |
| `bug-hunter` | Root-cause discovery with adversarial TDD | `<provider>:<model>` | Off | 4096 |
| `refactor-cleanup` | Dead-code pruning and standard-library simplicity | `<provider>:<model>` | Off | 4096 |
| `frontend-ui` | High-fidelity responsive web interfaces with visual MoA | `<provider>:<model>` | Off | 8192 |
| `deep-architect` | Distributed systems & complex architecture design | `<provider>:<model>` | On | 8192 |
| `math-logic` | Deterministic proofs with self-consistency sampling | `<provider>:<model>` | Off | 8192 |
| `creative-brainstorm` | Divergent lateral thinking with high-temperature candidates | `<provider>:<model>` | Off | 4096 |

Add your own presets in the settings card — every parameter in `PresetSchema` is available per preset.

### Candidate Personas (`role_persona`)
Assign archetypal engineering mentalities to individual candidate slots to ensure genuine perspective divergence:
- **`minimalist` (Ponytail Senior)**: standard library first, zero external dependencies, minimal moving parts.
- **`robustness`**: defensive coding, boundary validation, graceful fallback handling, idempotent operations.
- **`performance`**: algorithmic complexity minimization, memory efficiency, zero-copy operations.
- **`tester`**: test-driven methodology, high branch coverage, explicit assertion design.
- **`general`**: balanced standard engineering approach.

---

## 🤝 Consilium Round 2 (Peer Critique) & Syntax Auto-Fix Gate

- **Consilium (Round 2)**: Enable `peer_critique_enabled: true` in preset settings. Each candidate receives peer proposals and submits an improved, hardened iteration before judge evaluation.
- **Syntax Pre-Check Gate**: In-memory JS/MJS and JSON syntax verification runs automatically on all candidate files. If a proposal contains syntax errors, it is flagged with `[⚠️ Syntax Warning]` and the judge receives a strict mandate: *if this candidate has superior design, auto-correct the syntax in the synthesized deliverable and award them the win*.
- **User Candidate Override**: Enable `allow_candidate_override: true` to preserve candidate sandboxes in `.moa/<runId>/candidate-N/`. At any time, promote any candidate using `/moa promote <runId> <candidateIndex>` or the UI button. Failed promotion attempts preserve the candidate workspace for retry, and promotion refuses destination symlinks (including dangling ones) that resolve outside the workspace.

---

## ⚙️ Configuration (`settings.yaml`)


Configure presets and model pipelines in `settings.yaml` or through the Web UI Settings panel (Settings → Plugins → Mixture of Agents):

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

### Configuration Parameters

| Parameter | Type | Default | Description |
|:---|:---|:---|:---|
| `enabled` | `boolean` | `true` | Master switch for the `/moa` command, turn routing and `POST /dsh-moa/run` (editable in the settings card) |
| `default_preset` | `string` | `"default"` | Preset invoked when typing `/moa <prompt>` without an explicit preset |
| `presets` | `array` | `[...]` | Named presets; selected via `/moa <name> <prompt>` or `/moa --preset=<name> <prompt>` |
| `presets[].reference_models` | `array` | `[...]` | Proposer models queried concurrently during the proposal phase |
| `presets[].aggregator` | `object` | `{...}` | Judge model responsible for synthesis, critique, and winner selection |
| `presets[].ask_clarifying_questions` | `boolean` | `true` | Synthesize a clarifying questionnaire for broad/underspecified prompts (per preset) |
| `presets[].curator_synthesis` | `boolean` | `false` | Curator mode: evaluates strongest parts across candidates using the antipatterns rubric and advises an assembler model |
| `presets[].stream_aggregator` | `boolean` | `true` | Stream judge/aggregator tokens live in real-time with zero TTFT wait |
| `presets[].quorum_enabled` | `boolean` | `false` | Straggler mitigation: proceed with synthesis once >= 60% candidates respond |
| `presets[].grace_period_sec` | `number` | `10` | Grace period in seconds to wait for stragglers after quorum is reached |
| `presets[].aggregator_fallbacks` | `array` | `[]` | Ordered fallback judge models tried if primary aggregator encounters transient errors |
| `presets[].local_preflight_check` | `boolean` | `true` | Zero-token local AST, JSON, and bracket balance verification for candidate code blocks before the Judge panel |
| `presets[].early_exit_consensus_enabled` | `boolean` | `false` | Bypass Judge evaluation and promote directly when candidate solutions reach high semantic consensus |
| `presets[].early_exit_threshold` | `number` | `0.95` | Token-level similarity threshold (0.50 to 1.00) required to trigger early exit consensus |
| `presets[].blind_evaluation` | `boolean` | `false` | Anonymize candidate model names for the judge/curator to eliminate family/brand bias |
| `presets[].reference_timeout_sec` | `number` | `60` | Per-candidate execution timeout in seconds |
| `presets[].aggregator_timeout_sec` | `number` | `180` | Aggregator/judge synthesis timeout in seconds |
| `presets[].reference_temperature` / `.aggregator_temperature` | `number` | `0.6` / `0.4` | Sampling temperatures for proposers and judge |
| `presets[].max_tokens` | `number` | `4096` | Max output tokens per model call |
| `presets[].judge_criteria` | `string` | `""` | Optional extra evaluation criteria passed to the judge |
| `prices` | `map` | `{}` | Custom USD-per-1M-token rates (`"provider/model"`, `"provider/*"`, `"*"`) applied to cost estimation |
| `pr_review_bot_enabled` | `boolean` | `false` | Top-level switch for the Gitea PR review bot; also controllable from the settings card |
| `pr_review_gitea_url` | `string` | `""` | Gitea base URL used by the PR review bot (top-level; never returned by `GET /dsh-moa/presets`) |
| `pr_review_gitea_token` | `string` | `""` | Gitea API token for posting reviews (top-level secret; backend-only) |
| `pr_review_webhook_secret` | `string` | `""` | HMAC secret validating `POST /dsh-moa/webhook/pr` (top-level secret; backend-only) |
| `pr_review_strict_blocking` | `boolean` | `false` | Block PR merge/recommendation on review failures (top-level) |
| `pr_review_allowed_repos` | `string` | `""` | Comma/newline-separated `owner/repo` allowlist for PR webhooks/reviews; empty means fail-closed (top-level) |
| `presets[].enable_ecosystem_context` / `.sync_with_memory_brain` | `boolean` | `true` | Per-preset ecosystem/context integrations (not top-level config) |
| `presets[].benchmark_suite_enabled` | `boolean` | `true` | Allow `POST /dsh-moa/benchmark` for this preset; `benchmark_max_cases` defaults to 5 and `benchmark_eval_timeout_sec` to 30 |
| `presets[].multi_column_stream_enabled` / `.ast_heatmap_enabled` | `boolean` | `true` | Feature gates for the stream and AST heatmap endpoints (403 when disabled) |
| `presets[].outcome_autopilot_enabled` / `.outcome_autopilot_min_samples` | `boolean` / `number` | `true` / `3` | Outcome-aware `auto` routing from measured verdicts; disable or require more samples per rival preset |
| `presets[].isolated_execution_backend` / `.isolated_memory_mb` | `string` / `number` | `"none"` / `2048` | Opt-in Test Gate/runtime profiler isolation: `none`, `auto` (fallback to Node permissions), or explicit `bwrap` (skipped/unsupported when unavailable); memory cap in MiB for `prlimit --as` (0 disables) |
| `presets[].fix_max_attempts` / `.fix_budget_usd` / `.fix_test_command` | `number` / `number` / `string` | `2` / `0` / `""` | Bounded `/moa --fix` attempts (max 4), optional USD budget (0 = unlimited), optional trusted test command override |

> **Privacy note:** in refinement mode, readable project files (up to ~16k characters; dotfiles such as `.env*` are excluded) are included in the prompts sent to the configured candidate and judge providers. Avoid running `/moa` in projects whose non-dotfile files contain secrets.

---

## 📊 REST API & Endpoints

> [!IMPORTANT]
> **Authentication & Access Control**: Browser/local HTTP API endpoints enforce fail-closed authentication via the DeepSeek Harness Connection Service (`ctx.connection.requestRejection`) plus loopback Host checks. Forwarded/proxied requests (`X-Forwarded-For` with a non-loopback address) are rejected unless the connection service explicitly verifies them; a matching cookie name or cookie presence is never treated as authentication (#405). Mutation endpoints additionally require loopback origin and CSRF validation (`sec-fetch-site`). The Gitea webhook `POST /dsh-moa/webhook/pr` is intentionally excluded from browser-session auth: it requires a valid HMAC signature and an explicit non-empty `pr_review_allowed_repos` allowlist entry; otherwise it fails closed. Promoted preview reads, swarm file writes, workspace scans, and semantic-cache cleanup validate path containment and reject symlink escapes; the one-click updater validates the exact package specification/version, profile name, and HTTPS registry before spawning the DSH CLI, and lockfile PIDs are bounded safe integers.

| Endpoint | Method | Description |
|:---|:---|:---|
| `/dsh-moa/status` | `GET` | Health/enablement & pricing freshness snapshot used by the settings card status chip |
| `/dsh-moa/health` | `GET` | Dedicated health endpoint reporting `healthy`/`degraded` state and stale pricing details |
| `/dsh-moa/presets` | `GET` | Returns configured presets, default preset, and non-secret `prReview` flags (configured booleans only; tokens/secrets never returned) |
| `/dsh-moa/presets` | `POST` | Replaces presets/default preset/enabled and applies top-level `pr_review_*` keys after schema validation (400 on invalid payload) |
| `/dsh-moa/models` | `GET` | Lists models available for candidate/judge slots |
| `/dsh-moa/history?limit=20&offset=0` | `GET` | Returns recent MoA runs with candidates, winner, cost, and tokens |
| `/dsh-moa/leaderboard` | `GET` | Computes model win-rate leaderboard and average execution costs |
| `/dsh-moa/runs/<id>` | `GET` | Returns a single recorded run by id |
| `/dsh-moa/run` | `POST` | Runs the full MoA pipeline over HTTP (400 when `enabled: false`) |
| `/dsh-moa/diff` | `GET` | Computes line-by-line diff between candidate runs or curator synthesis |
| `/dsh-moa/promote` | `POST` | Manually promotes candidate workspace files to project root (`candidate` index or `candidate: 'workbench-glue'`) |
| `/dsh-moa/benchmark` | `POST` | Runs baseline + proposer + real judge benchmark (403 when preset disables it; respects preset timeout and clamps cases) |
| `/dsh-moa/webhook/pr` | `POST` | Gitea PR review webhook: HMAC-authenticated, requires non-empty `pr_review_allowed_repos` and valid repository/PR number |
| `/dsh-moa/cache` | `GET` | Returns semantic cache stats, hit/miss counters, and saved token metrics |
| `/dsh-moa/cache` | `POST` | Purges cached candidate generations with optional olderThanMs filter |
| `/api/dsh-moa/update` | `POST` | One-click plugin updater from npm with safe-write verification |
| `/dsh-moa/stream/:id` | `GET` | SSE stream for multi-column candidate generation (#295); 403 when preset sets `multi_column_stream_enabled: false` |
| `/dsh-moa/ast-heatmap` | `POST` | AST multi-candidate consensus scoring & contested block resolution (#297); 403 when preset sets `ast_heatmap_enabled: false` |
| `/dsh-moa/arena/leaderboard` | `GET` | Human jury Battle Arena ELO leaderboard (#294) |
| `/dsh-moa/arena/vote` | `POST` | Records human blind vote and updates pairwise ELO ratings (#294) |
| `/dsh-moa/mixer/stitch` | `POST` | Assembles and generates judge directive for operator-selected blocks (#296) |
| `/dsh-moa/timeline/:id` | `GET` | Historical stage-by-stage consensus snapshots (#320) |
| `/dsh-moa/timeline/fork` | `POST` | Forks execution session from an intermediate decision point (#320) |
| `/dsh-moa/outcomes` | `GET` | Outcome ledger summary, recent measured verdicts, and explainable `auto` recommendation |
| `/dsh-moa/runs/:id/workbench/hunks` | `GET` | Candidate hunks relative to the run base snapshot (`candidate`, optional `file`) |
| `/dsh-moa/runs/:id/workbench/promote-hunks` | `POST` | Three-way merge and promote selected hunks; 409 with conflict details and no writes on conflict |
| `/dsh-moa/tool/run` | `POST` | Structured `moa_run` contract for CI/headless callers (consensus or closed-loop fix) |
| `/dsh-moa/tool/manifest` | `GET` | `moa_run` name, description and typed parameter schema |

---

## 🧪 Testing

Run the automated test suite:

```bash
npm test
```

---


## 🛠️ Internal Tooling & Development

For local verification and package integrity validation:
- `npm test`: runs the client bundle parity check, package hygiene check, ESLint, and the Node test suite (730+ tests)
- `npm run lint`: runs ESLint over server, client, test, and script sources
- `./deploy.sh`: local infrastructure validation script (verifies package size, identity parity in package.json/cordis.patch.yml/client.js, and tests). Excluded from the published npm package.

## 📄 License

MIT © [GooDAnDReaDY](https://github.com/GooDAnDReaDY)
