## 0.3.7 (2026-12-27)

### Compatibility
- DSH `0.4.0-rc.1`: `engines.dsh` and DSH `@deepseek-ai/dsh-*` peer ranges extended with `>=0.4.0-rc.1 <0.5.0-0` while preserving 0.2/0.3 support (#438).
- Verified DSH 0.4 runtime/UI contracts and added semver regression coverage.

## 0.3.6 (2026-12-25)

### Fixed
- **Test Gate allowed roots (#428)**: removed the environment-derived `NVM_DIR` root from `allowedReads`; canonical `nodeRootReal` and `nodeBinReal` already cover Node/npm/pnpm from nvm without granting read access to the wider nvm tree. Closes the Mimosa high `realpathOrResolve(process.env.NVM_DIR)` push-gate finding.
- **Runtime profiler candidate path (#428)**: `buildIsolatedCandidateModule` now returns an `isCjs` flag instead of a dynamic filename; the profiler chooses only literal `candidate.cjs`/`candidate.mjs` and resolves it through `assertPathContained(tempDir, candidateFilename)` before writing or passing it to the sandbox. Closes the Mimosa high path-traversal push-gate finding. Added regression coverage.
- **Release continuity**: 0.3.5 was published to npm and tagged in Gitea before the pre-push Mimosa gate blocked the GitHub mirror. 0.3.6 carries the same feature set as 0.3.5 plus these two hardening fixes and supersedes 0.3.5 on public channels; 0.3.5 is deprecated on npm.

## 0.3.5 (2026-12-25)

### Added
- **Outcome-aware autopilot**: completed runs append objective Test Gate/self-healing verdicts, cost, latency and slot diversity to `$DSH_HISTORY_DIR/moa-outcomes.jsonl` (`~/.dsh/moa-outcomes.jsonl`). The `auto` preset now uses measured per-category outcomes (pass rate adjusted for cost/latency) when at least two presets each have `outcome_autopilot_min_samples` (default 3) verdicts; otherwise it falls back to the complexity heuristic unchanged. Added `GET /dsh-moa/outcomes` and settings-card explanation; new preset fields `outcome_autopilot_enabled`, `outcome_autopilot_min_samples`.
- **`/moa --fix` closed-loop repair**: parser support and `runMoAFixLoop` with deferred candidate generation, Test Gate selection of the smallest passing diff, checkpointed promotion, post-apply verification, time-machine/base-snapshot rollback, bounded `fix_max_attempts` (1-4), `fix_budget_usd`, `fix_test_command`, and structured repair reports. Baseline test run detects already-passing workspaces.
- **Hunk-level promotion & three-way merge Workbench**: pre-promotion base snapshots (`.moa/<runId>/.base-snapshot/`), stable hunk diffs, `GET /dsh-moa/runs/:id/workbench/hunks`, `POST .../workbench/promote-hunks`, Workbench hunk selection UI and hunk-aware glue assembly. Local non-overlapping edits are preserved; conflicts return HTTP 409 without writes.
- **Opt-in isolated execution backend**: `isolated_execution_backend: none|auto|bwrap`; bubblewrap sandbox (`--unshare-all`, no network, read-only `/usr`, fresh `/tmp`/`/proc`/`/dev`, writable candidate dir) for shell-free allowlisted multi-language test commands (`node`, `npm`, `pytest`/Python, Go, Cargo and `&&` chains) and opt-in runtime profiling. Explicit `bwrap` reports `skipped/unsupported` when unavailable; `auto` falls back to the Node permission sandbox. Default `none` keeps static profiler and existing Test Gate behavior.
- **Callable MoA tool / headless API**: `moa_run` Cordis tool (typed parameters/output, lazy `dsh-tools` loading, concurrency-safe only with `apply:false`), `POST /dsh-moa/tool/run`, `GET /dsh-moa/tool/manifest`, shared `invokeMoA` contract returning structured JSON (`answer`, winner, files, diff, Test Gate outcomes, fixReport, cost, runId, error) with fail-closed workspace/auth/budget checks.

### Security & Correctness (pre-release audit #424)
- **Tool/API command injection removed**: `moa_run` and `POST /dsh-moa/tool/run` no longer accept caller-supplied `testCommand` or raw infrastructure callbacks/config (`execFn`, `checkpointFn`, verify/rollback hooks, canvas/time-machine objects, test-gate toggle). Executable test commands come only from operator preset configuration (`fix_test_command`/`test_command`/`self_healing_command`/package.json test script). Headless tool calls are rate-limited (1s).
- **Test Gate sandbox hardening**: `resolveReal` containment for candidate dirs and `node_modules`; external symlink targets are never granted `--allow-fs-read` or `NODE_PATH`; staging copies dereference internal symlinks and drop escaping ones; custom `HOME` is honored only when canonical path is strictly inside workspace/execution dir; generated runtime fence canonicalizes real paths for read/write/fsync/stat/open/rm/rename hooks (closes symlinked-workspace read escape). Regression tests cover external `node_modules` symlink PoC, pre-existing candidate symlink, and legitimate workspace modules.
- **Isolated backend hardening**: `extraReadOnlyPaths` must be canonical and non-sensitive; symlinked extra paths are skipped; resource limits via `prlimit` (CPU from timeout, 256 MiB file size, 1024 fds, 512 procs, 2 GiB address space default; preset `isolated_memory_mb`), abort escalates to SIGKILL; profiler rejects ambiguous/forged markers and invalid metrics and reports the effective timeout.
- **Fix loop correctness**: synthesis candidate re-test now uses the preset isolated backend; per-attempt `runId` alignment for report/outcomes/history (multi-attempt success returns `runId` of final attempt and `baseRunId`); tokens aggregated; post-apply verification exceptions trigger rollback; evidence heuristic no longer treats short instructions containing “error/fix” as CI logs; failure output embedded with a dynamic safe fence; hidden/sensitive paths excluded from hunk/patch output and promotion; partial hunk writes roll back; failed snapshot deletion is reported.
- **Outcome ledger**: prototype-safe maps/lookups, clamped min samples, removed absolute local path from `/dsh-moa/outcomes`; `/workbench/hunks` no longer echoes host `cwd`; raw `cwd` validation and strict candidate index parsing; Workbench UI resets hunk selections on candidate change; `stagePromotion` only snapshots/builds diff when retained/deferred or requested (`includePatch`), avoiding unnecessary writes on normal chat turns.
- **Updater card honesty (#426)**: removed the hardcoded `0.2.16` current version from the client state/fallback; the settings card now fetches `/api/dsh-moa/update` on mount, displays the real installed version, and only shows `Up to date` after a successful registry check (a registry failure shows an error instead of a false badge). Added a regression test.
- **Docs/tests**: README EN/RU/ZH, DESIGN, index and lockfile/version synchronized; feature tests expanded for symlink/fence/prlimit/profiler/CRLF/hidden-path/multi-attempt/tool-contract regressions.

### Tests
- Added feature test files covering outcome ledger/autopilot/index routing, hunk/three-way merge and Workbench routes, isolated backend/Test Gate/profiler paths, `/moa --fix` success/failure/rollback/budget/no-op flows, tool/invoke/headless contracts, and the 0.3.5 security/correctness regressions.

## 0.3.4 (2026-12-24)

### Added
- Vendored internal dsh-plugin-kit 0.2.0 into lib/kit/ (no runtime package dependency).
- Standard files and scripts/dsh-plugin-check.mjs; npm run check:self.

## 0.3.3 (2026-12-24)

### Fixed
- Hot-upgrade activation on DSH 0.3 (#418, inbound GitHub #3): removed the eager outer-ctx `webServer` registration fallback; web surfaces register only inside `ctx.inject(['webServer'], injectedCtx => ...)`. All route guards/effects use safe `getWebServer(ctx)` without direct `ctx.webServer` access. Static `inject` remains `['llm']` so headless profiles still activate without `webServer`; hot enable with an already-active `webServer` no longer throws `cannot get property "webServer" without inject`, and install/rollback/re-enable works in the same host session. Added strict-proxy regression tests. Also synchronized `package-lock.json` root version.

## 0.3.2 (2026-12-22)

### Fixed
- Updater CLI working directory fallback honors DSH_HOME instead of always using ~/.dsh.

## 0.3.1 (2026-12-22)

### Fixed
- `/dsh-moa/webhook/pr` declares `auth: 'anonymous'` for DSH 0.3 route auth (#415).

## 0.3.0 (2026-12-19)

- DSH 0.3 Desktop (#411): one-click updater accepts the admitted owner Peer from DSH 0.3 WebServer; legacy host/origin checks remain.
- DSH 0.3 (#412): loopback /dsh-moa/health declares auth anonymous while keeping local guards.

## 0.2.99 (2026-12-17)

### Additional pre-publish security hardening (#405)

- **Preview path containment**: `createPromotedPreview` only accepts safe workspace-relative HTML paths and resolves them through `assertPathContained`, rejecting `..`/absolute/symlink escapes before reading disk. Valid promoted previews keep the same behavior.
- **Swarm writes, scanner, semantic cache**: swarm candidate file writes use containment checks inside the isolated worktree; workspace scan paths and semantic-cache cleanup resolve through `assertPathContained`, rejecting symlink escapes.
- **Updater argument validation**: `installExact` validates exact package spec/version, profile name, and HTTPS registry URL before spawning the DSH CLI; lockfile PIDs are bounded safe integers and malformed lock contents are ignored. Prevents option injection and unsafe PID handling.
- **Docs**: README.md / README.ru.md / README.zh.md document the path containment and updater validation guarantees; version bumped to 0.2.99.
- **Tests**: added `test/issue-405-hardening.test.mjs` covering preview traversal/symlink rejection, semantic-cache symlink escape, updater spec/PID validation, and workspace scan containment.

## 0.2.98 (2026-12-17)

### Security & correctness audit (#405)

- **Auth fail-closed (#393–#396, #405)**: браузерные/локальные HTTP API закрыты проверкой Connection Service (`ctx.connection.requestRejection`) и loopback `Host`. Forwarded/proxied запросы с не-loopback `X-Forwarded-For` получают 401, если сервис соединений явно не подтвердил их. Сопоставление имени cookie или наличие cookie больше не считается аутентификацией (`hasClientCredentials` и связанный prod-путь удалены). `isLoopbackCookieName` больше не угадывает authority по списку портов.
- **PR review webhook**: `POST /dsh-moa/webhook/pr` намеренно вне браузерной сессии, но требует валидную HMAC-подпись и явную непустую запись в `pr_review_allowed_repos`; пустой allowlist теперь default и fail-closed. Убраны захардкоженные хост/репозиторий/PR #1; репозиторий и номер PR валидируются, ревью выбирает настроенные review slots и реальный aggregator, HTTP-вызов имеет timeout и запрет redirect.
- **PR review config/UI**: 6 ключей `pr_review_*` применяются только как top-level config и возвращаются `GET /dsh-moa/presets` только в виде несекретных флагов `prReview` (секреты не раскрываются). Переключатель PR-бота в карточке настроек привязан к top-level состоянию и сохраняется в REST.
- **Test Gate containment**: тестовая команда для `npm/pnpm/yarn test` разрешается из доверенного workspace `package.json`; кандидат не может переопределить доверенный скрипт. Без доверенного манифеста допускается только простой `node ...` вызов с безопасными литеральными аргументами, запускаемый напрямую через `spawn(execPath, argv, {shell:false})`. Создание дочерних процессов запрещено всегда (`--allow-child-process` отсутствует). Пути и команды кандидатов проверяются на traversal вне каталогов исполнения/кандидата; hard timeout завершает процесс и возвращает exit 124. Adversarial TDD использует фиксированный нормализованный тестовый путь/команду, git-tournament и self-healing — очищенное окружение и доверенный манифест.
- **Runtime profiler**: удалено исполнение недоверенного кода через `node:vm`. Гейт теперь выполняет только статическую валидацию entrypoint и честно возвращает `skipped/staticOnly/executionDisabled` без выдуманных метрик CPU/Memory/ops/sec. Обновлены директивы и локализованные подписи.
- **Workspace/promotion**: очистка и артефакты привязаны к `.moa/<runId>/` и не трогают другие запуски. Неудачный промоушн сохраняет рабочую область кандидата. `assertPathContained` проверяет физические компоненты путей и отклоняет symlink-назначения, включая висячие. Workbench assemble требует существующий run и совпадающий `cwd`, не принимает `force:true` из UI; `/dsh-moa/promote` поддерживает индекс кандидата и `candidate: 'workbench-glue'`. Контекст использует `relativePath`; developer preferences уважают `DSH_HOME`/`DSH_STORAGE_DIR`; `isTestEnvironment` не срабатывает на пути, содержащие `test`.
- **Ecosystem/config purity**: `enable_ecosystem_context` и `sync_with_memory_brain` перенесены в `PresetSchema`; убраны неиспользуемые `pr_review_*` поля из пресета; `benchmark_suite_enabled` включён по умолчанию. Smart routing получает реальный leaderboard/Elo и вызывает настроенный resolver; `MoaService` возвращает фактически выбранный пресет.
- **Benchmark & gates**: benchmark-эндпоинт запускает baseline, все reference-слоты и реальный judge-синтез, валидирует ответ судьи, считает фактическую стоимость кандидатов и судьи, ограничивает `maxCases` (1–20) и уважает `benchmark_suite_enabled`, preset timeout; stream и AST heatmap возвращают 403 при отключённых preset-флагах. Rebuttal debate учитывает `rebuttal_max_critique_tokens`.
- **UI/i18n**: добавлены недостающие строки `aggregator.*` (включая profiler/visual/self-healing/quota) в `en`/`zh`, исправлен цвет workbench viewer на theme-переменную, удалён принудительный `force:true` из промоушна.
- **Tests/tooling**: добавлен `test/issue-405-audit-fixes.test.mjs` (13 регрессий), обновлены тесты auth/test-gate/profiler/presets/benchmark под новое поведение; сетевой тест pricing #391 изолирован mock-каталогом; `semver` добавлен явным devDependency. Полный `npm test`: 658/658 PASS.

## 0.2.97 (2026-12-14)

- Chore (#403): `.gitignore` больше не допускает коммит runtime-состояния других плагинов — шаблоны `dsh-key-rotation-state*` и `*-state-journal.jsonl`. Причина появления файлов в чужом каталоге зафиксирована в `dsh-key-rotation#656` (fallback `process.cwd()` в `resolveStatePath`).
- Test: `routes-hardening` #74 пропускает кейс с mode 0o000 под root (CI-контейнеры читают такой файл), вместо падения на 0 !== 1.
- Fix (compat): `engines.dsh` и DSH peer-диапазоны получили явный arm `>=0.3.0-alpha.1 <0.4.0-0`; прежний открытый range `>=0.1.7-rc.2` отклонял `0.3.0-rc.1` установочным гейтом semver без includePrerelease. Добавлен `test/engines-gate.test.mjs`.

## 0.2.96 (2026-12-04)

- UI: добавлена нативная ссылка `⭐ Star on GitHub` в футер действий настроек (`actions.star_cta`, `en`/`zh`). (Refs: #401)

## [0.2.94]

## 0.2.95

- CI: матрица Linux/Windows/macOS и Node 22/24 в `.gitea/workflows/test.yml`, с явным разделением «юниты» и «сборка + pack-check + lint» (#371).
- DX: новый `npm run test:local` запускает юнит-тесты до нативных проверок, чтобы отсутствие `@esbuild/win32-x64` не скрывало результат прогона.
- Docs: `docs/testing/platform-matrix.md` фиксирует, какие проверки платформенно-зависимы и почему.

### Fixed
- `presets` живёт в volatile-боксе схемы: ответы `/dsh-moa/presets` и проверки маршрутов полагались на инъекцию `plainConfig`. Теперь маршрут разворачивает бокс сам (#365, #393).
- `postReviewToGitea` больше не подставляет наш хост, владельца, репозиторий и PR#1: все значения обязательны, адрес берётся из нового ключа `pr_review_gitea_url`, при отсутствии ревью пропускается с предупреждением (#394).
- `isLoopbackCookieName` больше не содержит списка портов 3000/3080/3082: authority берётся из `Host` запроса, дополнительные порты можно передать явно (#395).
- `hasClientCredentials` теперь участвует в прод-пути: forwarded-запрос без клиентских креденшелов получает 401 (#396).
- `resetMemoryCatalog` вызывается при изменении `prices` через `/dsh-moa/presets` (#396).

### Tests
- 17 ранее скрытых падений (#365/#366/#368/#389) устранены: тесты работают с той же развёрткой схемы, что и прод; добавлены тесты на #394 и на участие `hasClientCredentials` в гейте.

# Changelog

## 0.2.93 (2026-11-27)

### Fixed: pricing catalog self-healing (#391)
- Found on production during the 0.2.92 smoke: a transient timeout in the startup pricing fetch left `/dsh-moa/health` degraded (`pricingStale: true`) until the NEXT restart, even though OpenRouter was reachable.
- `triggerPricingRefresh()`: throttled stale-aware refresh entry point. Failures schedule a retry with growing backoff (5 min -> hourly cap, unref'd); success resets the backoff and clears pending retries.
- `GET /dsh-moa/status` triggers the throttled refresh when the catalog is stale, so any status poll after a transient outage self-heals without a restart.
- Tests: retry schedule + recovery, staleness clearing, status-route trigger wiring.


## 0.2.92 (2026-11-27)

### Cycle 3: Guarded Critique, Multi-file Ablation, Auto Profile
- **Guarded peer critique (#387)**:
  - `critique_guard_mode: 'compete' | 'strict'` (default compete): the refined answer is never allowed to destroy the original - it becomes an additional candidate (distinct sandbox, `(critiqued)` label, own usage accounting) and the judge picks between the pair.
  - Verified by the ablation: guarded critique restores the seed-set pass-rate to **100%** (unguarded critique regressed it to 91.7% - the critic broke a correct solution) at nearly identical cost (692 vs 672 tokens/task).
  - `strict` mode: syntax-broken refinements rejected outright; a refined variant failing the test gate the original passed is dropped after the run.
- **Multi-file ablation tasks from real project history (#388)**:
  - 8 tasks with real issue origins (#363/#364/#365/#369/#370/#389): repro context before the fix, prompt with the defect, fixed `node --test` harness against the submitted files (multi-file candidates with traversal-safe block extraction).
  - First multi-file measurement (DeepSeek V3, 72 calls): baseline 62.5%, moa-2-judge 62.5% (identical failure set), critique-guarded 50%. Honest decision block: same-model ensembles do not pay on this set with a strong model - ensemble value requires slot diversity (different models/roles), tracked as the follow-up measurement.
  - Canonical implementations live as real files under `scripts/ablation/canonical/`; discriminability guards cover the multi-file set in both directions on every `npm test`.
- **Auto profile (#389)**:
  - `estimateTaskComplexity(prompt)`: deterministic bounded score (spec length, file mentions, multi-step structure, hard-engineering markers, ambiguity).
  - The `auto` preset (14 presets by default) escalates to `fast`/`balanced`/`deep` through the measured thresholds (< 0.35 / <= 0.7 / > 0.7); explicit presets always win; the decision (score + signals) is logged and attached to the run context.
- Runner: `--set compact|multifile|all` (default compact), `--extra-header`, retry with backoff on HTTP 429/5xx, `NODE_TEST_CONTEXT` sanitization.

### Dev hygiene (carried from 0.2.91 cycle)
- #374: eslint flat config (no-undef) wired into `npm test`.
- #373: `@test-seam` documentation for `hasClientCredentials` / `resetMemoryCatalog`.


## 0.2.91 (2026-11-19)

### Measured Quality Profiles & Ablation
- **fast / balanced / deep quality profiles (#368)**:
  - Three shipped quality profiles backed by the first full ablation measurement (#367, DeepSeek V3, 12 tasks x 4 configurations).
  - `balanced` (new): two candidates + judge with peer critique OFF by default - the measurement showed peer critique regressed pass-rate (91.7% vs 100% baseline; the critic broke a correct solution).
  - `deep` (new): three candidates + security gate, 8192 tokens; peer critique and heavy gates remain expert opt-in per the same measurement.
  - `fast` (existing) confirmed as the single-candidate baseline-tier profile.
  - Profiles ship as ordinary presets (13 by default) selectable in the settings card; expert flags remain per-preset overrides.

- **Ablation infrastructure and first measurement (#367)**:
  - `scripts/ablation/` - 12-task seed set with objective validators (fixed `node --test` harnesses against the candidate `impl.js`; substring checks are impossible by construction), runner with configuration matrix (`baseline-single` / `moa-2-judge` / `moa-2-critique` / `moa-gates-syntax`), pass-rate / tokens / cost / latency metrics, results aggregated in `docs/benchmarks/RESULTS.md` with raw JSON per run.
  - Discriminability guards run on every `npm test` in both directions: canonical correct implementations must pass every validator, empty implementations must fail - harness drift blocks CI instead of skewing a measurement.
  - First measurement executed: DeepSeek V3, 144 calls (~$0.14): baseline-single 100% (339 tokens/task), moa-2-judge 100% (660), moa-2-critique 91.7% (peer critique regressed a correct solution), moa-gates-syntax 100% (880). Decision block in RESULTS.md.
  - Runner hardening: `--extra-header` (provider session headers), `--ollama-native` (native `/api/chat` with `think:false` for reasoning models), 3-attempt backoff retry on HTTP 429/5xx, `NODE_TEST_CONTEXT` sanitization so nested test-runner contexts cannot neuter validators.

### Test & Tooling Hygiene
- **eslint no-undef coverage (#374)**: flat `eslint.config.mjs` with scoped platform globals (server lib, generated client bundles, tests, scripts); `eslint .` wired into `npm test`; `npm run lint` standalone. Whole tree lints clean.
- **Test-seam documentation (#373)**: `hasClientCredentials` and `resetMemoryCatalog` marked `@test-seam` with reasons - the dead-export scan no longer flags them as accidental dead code.


## 0.2.90 (2026-11-19)

### Cross-Platform Correctness & Settings Ownership
- **Canonical POSIX Path Normalization in Workbench (#363)**:
  - Added `normalizeRelativePath()` in `lib/workspace/security.js`: the canonical POSIX form of a workspace-relative path, independent of `process.platform`.
  - `parseFileScores` and `assembleWorkbenchSelection` (write and read sides) now share this single normalization, so judge-returned `src/auth.ts` matches candidate sandbox keys on every platform.
  - Fixed the Windows-only failure where `path.normalize` produced `src\auth.ts`, dropping `MOA_FILE_SCORES` matches and breaking the Interactive Workbench "Pick & Mix" flow.

- **Test-Gate Path Scanner no longer treats HTTP route literals as host paths (#364)**:
  - New `isHostAbsolutePath()` in `lib/moa-sandbox.js`: a token is a host filesystem path only when it is a Windows drive path or a POSIX path rooted at a known system directory; a bare leading slash is no longer an "absolute path" on any platform.
  - `scanPathTokensForLeak` and the generated fence code share this helper instead of branching on `process.platform`; `/health`, `/users/me`, `/api/v1/...` literals no longer fail the gate on Windows.
  - Closed an acceptance gap: `/etc/passwd`, `/etc/shadow`, `/etc/group`, `/etc/gshadow`, `/etc/sudoers` no longer pass the `SAFE_SYS_DIRS` whitelist (new `SENSITIVE_SYSTEM_FILES` guard in both the scanner and the fence code).

- **Single Owner for Preset Flags - Config Slimmed, TUI Writes Into the Active Preset (#365)**:
  - `Config` reduced to the 13 actually-consumed global keys (`enabled`, `default_preset`, `smart_routing_*`, `prices`, `presets`, `pr_review_*`, ecosystem toggles); `PresetSchema` is the single source of truth for preset flags.
  - TUI preset toggles (Test Execution Gate, Interactive Workbench, Ask Clarifying Questions, Uncertainty Scoring) now write into the active preset (`presets[<index>].<flag>`) instead of dead top-level keys - TUI writes now actually influence the pipeline.
  - `POST /dsh-moa/presets` applies preset-scoped top-level keys to the target preset and rejects unknown keys with HTTP 400 instead of silently dropping them.

- **Eleven Built-in Presets and Working Smart Routing (#366)**:
  - Added eight shipped presets matching the router intent classes: `code-review`, `security-audit`, `bug-hunter`, `refactor-cleanup`, `frontend-ui`, `deep-architect`, `math-logic`, `creative-brainstorm` - each with meaningful parameters (peer critique, blind evaluation, security gate, adversarial TDD, visual MoA, self-consistency, temperatures).
  - The `fast-audit` intent rule now targets the existing `fast` preset; smart routing resolves every intent class to a real shipped preset with `isAutoRouted: true`.
  - README / README.ru / README.zh preset tables list the actual shipped presets; regression tests pin documentation to the shipped list.

### Honest Quality Gates
- **Mutation Testing Gate masks literals and comments (#369)**:
  - `buildMutableCodeMask()` excludes line/block comments, string and template literals (including interpolations and escapes) from mutation sites; `generateMutants` applies operators only to fully mutable matches, so `"true story"` is never mutated.
  - The mutant budget is no longer wasted on comment noise; the gate scope is documented as lexical-level operator inversion, not AST analysis.

- **Runtime Profiler resolves the entrypoint explicitly (#369)**:
  - Accepts `options.entrypointName`, `export default`, canonical names (`main`/`solve`/`run`/`handler`/`benchmark`), or a single declared top-level function; ambiguous multi-function candidates are skipped with a reason instead of benchmarking an arbitrary "last declared" function.
  - Skipped candidates carry no measurement and never compete for `fastestCandidate`; the directive reports the skip.

- **Security Fuzzer directive states its heuristic nature (#369)**:
  - Directives explicitly mark the scan as static pattern-based heuristic ("review leads, not measurements"); a clean scan is documented as "not a proof of security".

### Judge Prompt Budget & Telemetry
- **Directive budget for judge prompts (#370)**:
  - New `lib/pipeline/directive-budget.js`: gate procedure text is capped at clamp(15% of candidate payload, 4k..24k chars); directives are included by priority (blocking correctness signals first), never split mid-directive, and user judge criteria are mandatory.
  - Shared gate directives are assembled once and every judge prompt receives each directive exactly once; Stage 7 `fileScoringDirective` carries only synthesis-unique directives.
  - Telemetry: new `moa/directive-budget` event per stage and `directiveTelemetry` (included/omitted, chars, token estimate) exposed via `GET /dsh-moa/status`.

### Testing & Packaging
- **Platform-aware test skips and unit-only entry (#371)**:
  - Explicit skips with reasons and issue references for POSIX-shell, symlink-privilege and POSIX-mode-bit scenarios; Windows Node deny-output text accepted in the #260 assertion; path assertions use `path.join`/`normalize` instead of POSIX separator literals.
  - New `npm run test:unit` runs unit tests without the esbuild build check; `scripts/pack-check.mjs` spawns `npm.cmd` through a shell on Windows (EINVAL fix).
- Test fixtures anonymized (`testuser` instead of owner username) per publication anonymity rules.


## 0.2.89 (2026-11-11)

### Packaging, Client Chunks & Reliability
- **LANMode Browser Authentication in MoA Endpoints (#361)**:
  - Fixed false-positive HTTP 401 rejection on `/dsh-moa/presets`, `/dsh-moa/status`, `/dsh-moa/models`, `/dsh-moa/diff` when accessed via LANMode browser.
  - Delegated cryptographic HMAC session verification directly to DSH kernel `connection.requestRejection(req)` in `lib/access.js` before client credential heuristics, correctly admitting LANMode proxies targeting loopback authority (`127.0.0.1:3080`).
  - Preserved fail-closed defenses: cross-site CSRF blocked with HTTP 403 (`sec-fetch-site: cross-site`, mismatched Origin), spoofed/untrusted Host headers blocked with HTTP 403 (DNS-rebinding protection), unauthenticated LAN/forwarded callers blocked with HTTP 401, and mutating endpoints strictly gated by loopback same-origin `isSafeWriteRequest`.
  - Added dedicated regression suite `test/issue-361-lanmode-auth.test.mjs` (9 tests) and updated `test/audit-issue-257.test.mjs`.

- **Repository & Packaging Hygiene (#355, #356)**:
  - Tracked internal governance/deploy files (`AGENTS.md`, `index.md`, `deploy.sh`) in Gitea alongside `docs/design/DESIGN.md` while excluding them from `git archive` (`.gitattributes export-ignore`), `npm` (`package.json.files`), and GitHub (`scripts/publish-github.sh`).
  - Removed legacy release `*.tgz` tarballs from repository root, documented external packing (`npm pack --pack-destination /tmp`) in `AGENTS.md`, and integrated `scripts/pack-check.mjs` into `npm test` (fails on root `*.tgz` or any packed file > `262,144` bytes, warns at >= `256,000` bytes).
- **Client Bundle Splitting & Headroom Recovery (#357)**:
  - Extracted `CandidateDiffSection` and `InteractiveWorkbenchSection` into lazy chunk `lib/client.panels.js` (`29,134` bytes, loaded on demand via `require.async('./client.panels.js')` + `React.Suspense`).
  - Extracted Simplified Chinese dictionary (`zh`) into lazy chunk `lib/client.zh.js` (`32,783` bytes, loaded on demand via `require.async('./client.zh.js')`).
  - Reduced synchronous entrypoint `lib/client.js` from 97.6% of the DSH Store quota to `196,865` bytes (`65,279` bytes headroom). Updated `docs/design/DESIGN.md`.
- **Silent Rejection Elimination & Pricing Catalog Observability (#358)**:
  - Replaced silent `.catch(() => {})` handlers in `lib/pricing.js`, `lib/moa-stream.js`, `lib/history.js`, `lib/moa-swarm.js` (and client hooks/panels) with structured logging / `bestEffort`.
  - Added `getCatalogStatus()` in `lib/pricing.js` exposing `stale`, `lastFetchedAt`, `lastError`, `lastErrorAt`, and `modelCount`, surfaced via `GET /dsh-moa/status` and new `GET /dsh-moa/health`.
  - Expanded `dsh-plugin-preflight` check #1 detector to flag `.catch(() => {})` patterns in `lib/`.

## 0.2.88 (2026-11-10)

### Bug Fixes & Security Hardening
- **Benchmark & Autonomous PR Review Webhook Fixes (#349)**:
  - Replaced direct `ctx.config` property access in `lib/routes/benchmark.js` with dynamic `deps.live()` resolver, fixing Cordis un-injected context exception and kernel 400 response.
  - Implemented fail-closed webhook signature verification in `lib/pipeline/pr-reviewer.js` (empty secret rejects with 403).
  - Enforced `pr_review_bot_enabled` gate and configured repository verification (`pr_review_allowed_repos`) before triggering multi-model PR consensus.
- **DNS Rebinding Protection for Loopback Endpoints (#351)**:
  - Added strict `Host` header validation (`isTrustedLocalHost`, `hostNameOf`) to `getReadRejectionStatus` in `lib/access.js` and `isSafeWriteRequest` / `isTrustedUpdateRequest` in `lib/updater.js`.
  - Rejects foreign Host headers on loopback sockets with HTTP 403, neutralizing DNS rebinding attacks against read and mutation endpoints.
- **Silent Catch Elimination (#352)**:
  - Replaced all 9 bare `catch (_e) {}` blocks across `lib/commands.js`, `lib/routes/presets.js`, `lib/pipeline/ecosystem-context.js`, `lib/pipeline/multi-stream.js`, `lib/pipeline/knowledge-graph.js`, and `lib/moa-model-validator.js` with structured `bestEffort` calls.
  - Preset validation errors during GET and PUT are now cleanly captured and logged rather than silently dropped.
- **Dead Export Wiring & Pipeline Integration (#353)**:
  - Integrated `isVisualUiTask` into `lib/pipeline/runner.js` to automatically activate multimodal visual consensus when UI markup or frontend tasks are detected.
  - Connected `resetRuntimeCacheStats` into `POST /dsh-moa/cache` clear handler in `lib/routes/cache.js`.

### Build & Tooling
- **Reproducible Fresh Clone & Clean Lockfile (#350)**:
  - Added `@deepseek-ai/schemastery`, `@deepseek-ai/cordis`, and core DSH packages to `devDependencies` in `package.json`.
  - Upgraded vulnerable `zod 4.6.5` to `4.6.7` via npm package overrides.
  - Synchronized `package-lock.json` and purged outdated `pnpm-lock.yaml`, enabling clean, zero-failure `npm ci && npm test`.
  - Hardened `test/issue-298-rebuttal-debate.test.mjs` with isolated temporary workspace and unique runId to eliminate parallel test race conditions.

## 0.2.87 (2026-11-09)

### Documentation & Standards
- **Design Contract Route Policy & Publication Scope (#341)**: Added mandatory «Route Policy» (complete audit of 34 REST API endpoints with auth/write verification status) and «Publication Scope» tables to `docs/design/DESIGN.md` conforming to `project-deep-audit` and `project-design-contract`.
- **Production Visual Verification Evidence (#344)**: Generated crisp dual-column DSH native dark theme visual evidence `media/visual-verification.png` (105 KiB, < 256 KiB limit) and embedded into `README.md` under `## 🖼️ Visual verification`, added to `package.json.files` backing assets.

### Internationalization & Hardening
- **Canonical English Backend Strings (#342)**: Replaced hardcoded Russian labels (`Вариант A/B`) in `lib/pipeline/battle-arena.js` with canonical English `Candidate A/B` and localized entropy diagnostic warnings in `lib/moa-uncertainty.js` per `dsh-plugin-authoring` specification.
- **Ecosystem Localization Sync (#602)**: Logged translation task in `goodandready/dsh-russian-lang` for Release 12 WebUI components (Human Jury Battle Arena, Block Mixer, Decision Timeline).

### Code Quality & Simplification
- **Ponytail Dead Export Elimination (#343)**: Removed unused exported constants `COMPANION_REPOS` in `lib/pipeline/ecosystem-context.js` and `DEFAULT_KNOWLEDGE_FILE` in `lib/pipeline/knowledge-graph.js`.

## 0.2.86 (2026-11-07)

### Security & Hardening
- **Preflight and Security Audit Hardening (#338)**:
  - Eliminated bare empty catch blocks across `lib/services.js` with documented exception handlers preventing silent failures and satisfying preflight static analysis.
  - Hardened Cordis service resolution (`service(ctx, name)`, `getWebServer(ctx)`, `getWebServerPort(ctx)`) against context proxy traps in un-injected and test mock environments.
  - Verified full route authorization (`assertAuthorizedRequest` and `isSafeWriteRequest`) across all mutating API endpoints.
  - Verified line budgets (all source files <= 600 lines) and bundle size constraints (client bundle < 256 KiB).
  - Achieved 100% preflight pass (`FAIL=0`) and verified all 551 unit and integration tests passing.

## 0.2.79 (2026-11-06)

### Features
- **Cost/Quality Pareto Frontier Slider (#307)**: Added `lib/pipeline/pareto-frontier.js`, `getParetoProfile`, `calculateParetoEnsemble`, `applyParetoAdjustment`, and `pareto_slider_enabled`, `pareto_slider_position` (0–100%, default: 50) preset settings. Reactive trade-off slider balancing financial cost ($), consensus quality, and latency across 4 frontier tiers: Local Free Edge (0–25%), Economic (26–50%), Balanced Production (51–75%), and Ultra-Rigorous Consensus (76–100%). Dynamically estimates turn expenses and latency, automatically assigning curated reference and aggregator models. Emits `moa/pareto-adjusted` Cordis events.
- **Hard Token Budget Guard with Dynamic Auto-Scaling (#319)**: Added `lib/pipeline/budget-guard.js`, `evaluateHardBudgetLimit`, and `hard_budget_guard_enabled`, `hard_budget_limit_usd` (default: `0.02`), `hard_budget_policy` (`auto_downgrade` vs `fail_closed`) preset options. Pre-calculates projected turn costs against a strict monetary ceiling. Under `auto_downgrade`, dynamically substitutes costly cloud slots with zero-cost local edge models or economic tiers and scales candidate counts to stay strictly below the ceiling. Under `fail_closed`, halts execution immediately to prevent billing surprises. Emits `moa/budget-scaled` Cordis events.
- **Client WebUI Controls & Localizations (#307, #319)**: Added interactive slider and budget configuration inputs in `src/client/86-card-aggregator-ext2.js` with complete English, Chinese, and Russian localization.

## 0.2.78 (2026-11-06)

### Features
- **Hybrid Private Edge MoA & Cloud Judge Sanitizer (#306)**: Added `lib/pipeline/privacy-sanitizer.js`, `sanitizeSensitiveText`, `sanitizeCandidatesForCloudJudge`, `formatPrivacyDirective`, and `hybrid_edge_privacy_enabled`, `cloud_judge_sanitization_enabled`, `redact_paths`, `redact_secrets`, `redact_ips` preset settings. Scrubs internal absolute file paths (`/home/...`, `C:\Users\...`), private network IP addresses (`192.168.x.x`, `10.x.x.x`), API secrets (`sk-...`, JWTs, Bearer tokens, private keys), and personal emails before forwarding prompts or candidate proposals to external Cloud Judges, while preserving pristine originals locally for safe workspace promotion. Emits `moa/privacy-sanitized` Cordis events.
- **Heterogeneous Speculative Decoding with Local Draft & Cloud Verifier (#317)**: Added `lib/pipeline/speculative-verifier.js`, `estimateTokens`, `runSpeculativeVerification`, `createSpeculativeCallLlm`, and `speculative_draft_enabled`, `speculative_block_size` (default: `256`) preset options. Employs a rapid local edge model (e.g. Qwen 2.5 Coder 3B/7B via Ollama/MiniPC) to generate an initial high-throughput token draft block, which a powerful cloud verifier model validates, patches, and completes in a single fast pass. Accelerates response latency by 2–3x, measures effective tokens/sec throughput and speedup factors, and emits `moa/speculative-draft` Cordis events.
- **Client WebUI Controls & Localizations (#306, #317)**: Added interactive configuration controls for Hybrid Private Edge MoA and Heterogeneous Speculative Decoding in `src/client/86-card-aggregator-ext2.js` with complete English, Chinese, and Russian localization.

## 0.2.77 (2026-11-06)

### Features
- **Runtime CPU & Memory Profiler Gate (#315)**: Added `lib/pipeline/runtime-profiler.js`, `profileCodeExecution`, `runProfilerGate`, `formatProfilerDirective`, and `profiler_gate_enabled`, `profiler_iterations` (default: `100`), `profiler_timeout_ms` (default: `2000`) preset settings. Micro-benchmarks candidate JavaScript implementations in an isolated sandbox with hard timeout protection to measure execution latency, ops/sec throughput, and heap memory footprint. Injects objective performance telemetry directly into Judge arbitration to favor algorithmically optimal solutions. Emits `moa/profiler-complete` Cordis events.
- **Mutation Testing Gate for Candidate Tests (#316)**: Added `lib/pipeline/mutation-tester.js`, `generateMutants`, `auditCandidateMutations`, `runMutationGate`, `formatMutationDirective`, and `mutation_testing_enabled`, `min_mutation_score` (default: `0.70`) preset settings. Injects deterministic AST-level fault mutations (inverting relational operators, strict equality, arithmetic signs, boolean literals, and return statements) into candidate code and executes test suites against each mutant. Calculates Mutation Score (killed vs survived mutants) to expose tautological and false-positive tests, guiding the Judge to resilient implementations. Emits `moa/mutation-complete` Cordis events.
- **Client WebUI Controls & Localizations (#315, #316)**: Added configuration toggles for Runtime Profiler Gate and Mutation Testing Gate in `src/client/86-card-aggregator-ext2.js` with English, Russian, and Chinese localization.

## 0.2.76 (2026-11-06)

### Features
- **Adversarial White-Hat Security Fuzzing Gate (#302)**: Added `lib/pipeline/security-fuzzer.js`, `auditCodeSecurity`, `runSecurityAuditGate`, `formatSecurityAuditDirective`, and `security_gate_enabled` / `security_gate_strict_veto` preset settings. Runs an automated Red Team security auditor over candidate solutions prior to Judge arbitration, inspecting code for SQLi (CWE-89), OS Command Injection (CWE-78), DOM XSS (CWE-79), Path Traversal (CWE-22), ReDoS (CWE-400), Prototype Pollution (CWE-1321), Hardcoded Secrets (CWE-798), and TOCTOU races (CWE-362). Emits `moa/security-audit` Cordis events, calculates security scores (0–100), and issues blocking `SECURITY_VETO` directives to prevent adopting vulnerable code.
- **Chain-of-Verification (CoVe) Fact-Checking Gate for Code (#314)**: Added `lib/pipeline/cove-verifier.js`, `generateCoveQuestions`, `verifyCoveQuestion`, `auditCandidateCove`, `runCoveVerificationGate`, `formatCoveDirective`, and `cove_verification_enabled` / `cove_max_questions` preset settings. Generates 3–5 targeted factual API and module existence verification questions per candidate solution, verifying calls against Node.js standard libraries and declared project dependencies. Detects hallucinated APIs (e.g. `fs.readAllText`, `path.combine`, `crypto.generateRandomUuidString`), emits `moa/cove-verified` Cordis events, deducts hallucination penalties, and injects fact-checking guidance to Judge arbitration.
- **Client WebUI Controls & Localizations (#302, #314)**: Added interactive configuration toggles for the Adversarial Security Gate and Chain-of-Verification Fact-Checking Gate in `src/client/86-card-aggregator-ext2.js` with English, Russian, and Chinese localization.

## 0.2.75 (2026-11-06)

### Features
- **Stack-Aware Dynamic Persona Evolution from Project Manifests (#308)**: Added `lib/pipeline/manifest-stack.js`, `detectProjectStack`, `assignStackAwarePersonas`, `formatStackAwareDirective`, and `stack_aware_personas_enabled` (default: `false`) preset option. Automatically parses workspace manifests (`package.json`, `Cargo.toml`, `pyproject.toml`, `requirements.txt`, `go.mod`) to infer primary language, frameworks, and libraries. Dynamically specializes candidate proposers into complementary expert roles (e.g. React Optimization, TypeScript Strict Safety, Accessibility, FastAPI Async) to maximize hypothesis diversity. Emits `moa/stack-detected` Cordis event bus notifications.
- **Self-Learning Developer Preferences Metaprompt (#309)**: Added `lib/pipeline/developer-preferences.js`, persistent rule storage in `~/.dsh/moa/preferences.json`, `developer_preferences_enabled` (default: `false`), and `formatPreferencesDirective`. Injects developer coding principles and architectural preferences (strict typing, functional immutability, error boundaries) into the Judge synthesis prompt. Emits `moa/preferences-applied` Cordis event bus notifications.
- **Developer Preferences REST API Endpoints (#309)**: Added `lib/routes/preferences.js` mounting `GET /dsh-moa/preferences` to list active rules, `POST /dsh-moa/preferences` to add/update/toggle rules, and `DELETE /dsh-moa/preferences/:id` to remove rules.
- **Client UI Modularization & Localizations (#308, #309)**: Added settings toggles for Stack-Aware Personas and Developer Preferences in `src/client/86-card-aggregator-ext2.js` with English, Russian, and Chinese localization. Cleanly modularized aggregator card fragments to remain strictly below the 600-line limit per file.

## 0.2.74 (2026-11-06)

### Features
- **Dynamic Consensus Threshold & Multi-Judge Escalation (#300)**: Added `lib/pipeline/escalation.js`, `escalation_policy` (`single`, `auto_upgrade`, `council_majority`), `escalation_disagreement_threshold` (default: `0.40`), and `escalation_judge` preset settings. Measures pairwise candidate solution divergence (Disagreement Metric, 0.0–1.0) and automatically escalates when consensus is weak by upgrading to a senior flagship judge (`auto_upgrade`) or convening a 3-judge panel (`council_majority`). Emits `moa/judge-escalation` Cordis events and displays escalation decisions in client progress telemetry.
- **Self-Consistency Temperature Sampling for Single Models (#301)**: Added `lib/pipeline/self-consistency.js`, `self_consistency_enabled` (default: `false`), `self_consistency_samples` (default: `3`), and `self_consistency_temperatures` (default: `[0.2, 0.6, 0.9]`) preset options. Automatically expands single-model setups (e.g. local Ollama/vLLM or single API key) into parallel candidate slots with distinct sampling temperatures and complementary reasoning personas (`proposer`, `challenger`, `minimalist`), followed by majority agreement scoring and full MoA synthesis. Emits `moa/self-consistency-expand` Cordis events.
- **WebUI Controls & Localizations (#300, #301)**: Added interactive configuration sliders and selectors for Self-Consistency Sampling and Judge Escalation in preset settings card (`src/client/85-card-aggregator-ext.js`), complete with English, Russian, and Chinese localization.

## 0.2.73 (2026-11-05)

### Features
- **Cross-Candidate Unchanged Base Context Pruning (#305)**: Added `lib/pipeline/context-pruner.js`, `context_pruning_enabled` (default: `true`), and `context_pruning_diff_lines` (default: `5`) preset options to replace large, mostly-unchanged project base files in the Judge prompt with unified diff patches (---/+++ hunks), slashing Judge prompt tokens by 70–85% while preserving 100% of candidate files on disk for winner promotion.
- **Semantic Caching for Intermediate Candidate Generations (#318)**: Added `lib/pipeline/semantic-cache.js`, `createCachingCallLlm`, `semantic_cache_enabled` (default: `false`), and `semantic_cache_ttl_hours` (default: `168`) preset options to persist candidate model outputs locally by deterministic SHA-256 fingerprint, eliminating redundant API token costs during iterative testing and retry requests.
- **Semantic Cache Management HTTP Endpoints (#318)**: Added `GET /dsh-moa/cache` to inspect cache entries, saved tokens, and disk footprint, and `POST /dsh-moa/cache/clear` to purge cached entries.
- **Pipeline Events & Telemetry**: Added `moa/context-pruning` and `moa/cache-hit` Cordis event bus notifications, streaming live token savings directly to client progress telemetry.

## 0.2.72 (2026-11-05)

### Features
- **Zero-Token Local Pre-Judge Syntax Filter (#303)**: Added `lib/pipeline/syntax-filter.js` and `local_preflight_check` preset toggle (default: `true`) to validate code blocks, brackets, and syntax (JavaScript, TypeScript, JSON, Python) across all candidate outputs locally before passing them to the Judge LLM, filtering out malformed candidates or annotating syntax errors without consuming model tokens.
- **Early Exit upon Semantic Consensus (#299)**: Added `lib/pipeline/early-consensus.js`, `early_exit_consensus_enabled` (default: `false`), and `early_exit_threshold` (default: `0.95`) preset settings to compare normalized candidate outputs via Sørensen-Dice token similarity, automatically promote the winning solution when high consensus is detected, bypass the Judge synthesis phase, and record skipped token savings in execution telemetry.

## 0.2.71 (2026-10-31)

### Features
- **AST-Level Composite Merge via `dsh-context-lens` (#248)**: Added `lib/moa-ast-merge.js` and `ast_composite_merge_enabled` preset toggle to deduplicate imports and semantically merge JSDoc, type signatures, and function declarations across candidates using `@goodandready/dsh-context-lens` with clean fallback.
- **Speculative MoA with Fast-Draft & Multi-Auditor Diffs (#247)**: Added `lib/moa-speculative.js` (`speculative_moa_enabled`, `speculative_draft_model`) to generate a fast initial draft, dispatch parallel diff audits across reference models, apply valid SEARCH/REPLACE and diff hunks, and fall back to standard parallel MoA if the draft model fails.
- **Adversarial TDD Loop with Auto-Generated Unit Test Gate (#246)**: Added `lib/moa-adversarial-tdd.js` and `adversarial_tdd_enabled` preset toggle to synthesize edge-case unit test suites via a Red-Team Test Engineer model, execute them in isolated candidate sandboxes, and inject the verification report into the Judge context.

## 0.2.70 (2026-10-31)

### Features
- **Multimodal Visual MoA Consensus (#250)**: Added `lib/moa-visual-consensus.js` and `visual_moa_enabled` preset toggle to render UI/Frontend candidates in `@goodandready/dsh-live-canvas`, capture screenshots, and evaluate layout fidelity via `@goodandready/dsh-vision-bridge` with graceful fallback to text evaluation.
- **Empirical Elo Rating & Active Learning Leaderboard (#249)**: Added `lib/moa-elo.js` and `elo_ranking_enabled` preset toggle to compute pairwise Elo ratings segmented by task category (`frontend`, `backend`, `refactoring`, `testing`, `sql`, `general`), display Elo in the WebUI leaderboard, and weight Smart Routing preset selection by historical category Elo.

## 0.2.69 (2026-10-31)

### Features
- **Quota-Aware Provider Balancing (#253)**: Added `lib/moa-quota-balancer.js` and `quota_aware_balancing_enabled` preset toggle to query `@goodandready/dsh-key-limits` and `@goodandready/dsh-subscriptions` before Layer 1 generation and substitute low-quota slots with healthy fallback models.
- **Self-Healing Post-Promotion Build Loop (#252)**: Added `lib/moa-self-healing.js` (`self_healing_enabled`, `self_healing_max_retries`, `self_healing_command`) to verify promoted workspace files, request automated hotfix patches from the aggregator on build/test failure, and perform unconditional rollback via `@goodandready/dsh-time-machine` if retries are exhausted.

## 0.2.68 (2026-10-31)

### Features
- **MoA-to-Subagents Swarm with Isolated Git Worktrees (#255)**: Added `lib/moa-swarm.js`, `subagent_swarm_enabled` preset toggle, and `--swarm` CLI flag to provision isolated worktrees/sandboxes per candidate, execute autonomous subagent passes, collect git diffs, and guarantee worktree cleanup.
- **Prompt-Adaptive Dynamic Persona Synthesis (#254)**: Added `lib/moa-adaptive-personas.js` and `adaptive_personas_enabled` preset toggle to classify prompt domains (database, frontend, security, performance, testing, backend) and dynamically assign distinct complementary engineering personas to each proposer slot.

## 0.2.67

### Features & Terminal Interface
- **DSH Terminal User Interface (TUI) Settings Support via `tuiSettingsSections`** (#277):
  - Created `lib/tui-settings.js` implementing `buildTuiSection({ live })` and `applyTuiSettings(ctx, { live })` with dynamic Cordis injection `ctx.inject(['tuiSettingsSections'], ...)`.
  - Added interactive TUI settings controls for `enabled`, `default_preset` (with dynamic preset options), `interactive_workbench_enabled`, `ask_clarifying_questions`, `test_gate_enabled`, `smart_routing_enabled`, and `uncertainty_scoring_enabled`.
  - Added unit test suite `test/issue-277-tui-settings.test.mjs`.

### Hallucination Detection & Consensus Quality
- **Token-Level Uncertainty and Entropy Scoring for Hallucination Detection** (#256):
  - Created `lib/moa-uncertainty.js` implementing Shannon entropy calculation (`calculateTokenEntropy`) across `top_logprobs` distributions and scalar `logprob` surprisal.
  - Added `analyzeCandidateUncertainty` and `formatUncertaintyAnnotations` to detect high-entropy token spans (e.g. hallucinated method calls or signatures) and inject structured warnings into the Judge synthesis prompt when `uncertainty_scoring_enabled: true`.
  - Added `uncertainty_scoring_enabled` to `PresetSchema` and `Config`.
  - Added unit test suite `test/issue-256-uncertainty-scoring.test.mjs`.

## 0.2.66

### Build System & Client Quality Assurance
- **Modernized Client Builder `build-client` with esbuild, Atomic Writes, and no-undef Checks** (#276):
  - Refactored `scripts/build-client.mjs` following canonical `dsh-clinebot` architecture.
  - Integrated `esbuild.transformSync` for syntax validation and legal comments stripping.
  - Implemented atomic file generation via `tempOut -> renameSync`, eliminating race conditions during parallel testing.
  - Added automated validation for official DSH Store package limits (strictly $le 256$ KiB; current bundle 169 KiB).
  - Enforced `eslint --rule no-undef: 2` verification across the assembled client bundle with environment globals (`window`, `document`, `fetch`, `URLSearchParams`, `structuredClone`, etc.).
  - Added automated drift check (`build-client.mjs --check`) to the `npm test` pipeline.
  - Added test suite `test/issue-276-build-client.test.mjs`.

### Reliability & Preset Diagnostics
- **Dynamic Preset Model Validation via `ctx.llm` Provider Registry** (#283):
  - Created `lib/moa-model-validator.js` (241 lines) providing provider and model introspection:
    - `getActiveLlmProviders(ctx)`: inspects registered and configurable LLM providers from `ctx.llm`.
    - `getActiveLlmModels(ctx, providers)`: queries model catalogs per provider with timeout guardrails.
    - `validateSlot(slot, role, activeProviders, modelMap)`: identifies missing providers, unregistered providers, and dead models.
    - `validatePreset(preset, options)`: inspects reference candidates, aggregator model, and fallbacks.
    - `validateAllPresets(presets, ctx)`: aggregates diagnostic summaries and logs structured warnings (`logger.warn`).
  - Added `ctx.moa.validatePresets(presets)` and `ctx.moa.getActiveProviders()` to `MoaService`.
  - Integrated dynamic validation into `GET /dsh-moa/presets` and `POST /dsh-moa/presets` HTTP responses for real-time UI alerting.
  - Added comprehensive test suite `test/issue-283-model-validation.test.mjs`, expanding test suite to 351 tests (100% pass rate).

## 0.2.65

### Features & CLI / Chat Integration
- **Official Slash-Command `/moa` Registration via `dsh-commands`** (#275):
  - Created `lib/commands.js` (83 lines) implementing dynamic injection `ctx.inject(['commands'], ...)` and command registration via `commands.register(...)`.
  - Registered official slash command with `name: 'moa'`, `definitionId: '@goodandready/dsh-moa'`, input hint `[presets|history|status|<prompt>]`, description, and both handler and execute lifecycle methods.
  - Added introspection and convenience subcommands:
    - `/moa presets`: lists active configured MoA presets with advisor counts.
    - `/moa history`: inspects recent runs, winners, and token costs from history.
    - `/moa status`: returns active plugin enablement and default preset.
    - `/moa help`: displays command usage guide.
    - `/moa <prompt>`: dispatches MoA turn with real-time streaming consensus.
  - Added comprehensive unit tests in `test/issue-275-slash-commands.test.mjs`.

### Resilience & Error Handling
- **Centralized LLM Error Taxonomy and Candidate Failover Mechanism** (#282):
  - Created `lib/errors.js` (176 lines) establishing a comprehensive domain error hierarchy:
    - Base `MoaError` with `code`, `status`, `isRetryable`, and `fallbackEligible`.
    - Typed subclasses: `RateLimitError` (HTTP 429), `ContextOverflowError` (HTTP 400), `AuthenticationError` (HTTP 401/403), `ModelNotFoundError` (HTTP 404), `TransientNetworkError` (HTTP 502/503/504 / ECONNRESET / timeout).
    - `classifyLlmError(err)` helper parsing HTTP status codes, error messages, and codes.
    - `isFailoverEligible(err)` guard protecting against retrying or failing over non-recoverable errors (e.g. invalid API key).
  - Integrated candidate model failover in `lib/moa-candidates.js`:
    - Automatically redirects failed candidate queries to candidate-specific `slot.fallbacks`, global `options.fallback_models`, or `options.local_fallback_models` on rate limits (429), context overflows, and network timeouts.
    - Immediate fast-fail without wasted failover attempts on `AuthenticationError`.
    - Records `was_fallback: true` and `failoverReason` in candidate telemetry.
  - Enhanced `callWithTransientRetry` to leverage `classified.isRetryable` from the centralized taxonomy.
  - Added unit test suite `test/issue-282-error-failover.test.mjs`, bringing the test suite to 341 tests (100% pass rate).

## 0.2.64

### Features & Ecosystem Integration
- **Native Cordis Service ctx.moa** (#280):
  - Created MoaService class (lib/moa-service.js, 155 lines) providing in-process consensus pipeline execution and configuration introspection for peer plugins.
  - Registered ctx.provide("moa", moaService) and ctx.moa = moaService on the Cordis Context, enabling consumers to inject moa via ctx.inject(["moa"], ...) or direct property access.
  - Provided core in-process methods:
    - ctx.moa.run(options): in-process execution with preset routing, progress callbacks, stream delta dispatch, workspace containment, and time machine integration.
    - ctx.moa.getPresets(): returns active configured presets.
    - ctx.moa.getPreset(idOrName): returns a specific preset with fallback to default.
    - ctx.moa.getHistory(limit, offset): returns history runs and summary statistics.
    - ctx.moa.resolvePresetForPrompt(prompt): resolves the most suitable preset for a prompt.
    - ctx.moa.on(event, listener) & ctx.moa.emit(event, payload): event listeners and dispatch forwards.
  - Added comprehensive test suite test/issue-280-moa-service.test.mjs.

- **Cordis Event Bus Integration ctx.emit** (#281):
  - Introduced lib/events.js (30 lines) defining standard lifecycle events MOA_EVENTS:
    - moa/run-start: { runId, prompt, preset, candidatesCount, timestamp }
    - moa/candidate-complete: { runId, round, model, success, durationMs, tokens }
    - moa/critique-complete: { runId, critiquesCount }
    - moa/judge-verdict: { runId, winningIndex, winningModel, scores }
    - moa/run-finish: { runId, durationMs, totalTokens, totalCostUsd, promotedFiles, winnerIndex }
  - Integrated event emission into lib/pipeline/runner.js, lib/pipeline/fast-mode.js, lib/pipeline/promotion.js, and lib/moa-candidates.js with duration and model telemetry.
  - Ensured best-effort error isolation (emitEvent): listener crashes or missing event dispatchers never interrupt pipeline execution.
  - Added comprehensive test suite test/issue-281-event-bus.test.mjs, extending test suite to 331 tests (100% pass rate).

## 0.2.63

### Refactoring & Architecture
- **Pipeline Stage Pattern for `runMoAPipeline`** (#279):
  - Decomposed monolithic `lib/moa-runner.js` (593 lines, 7 lines from 600-line budget limit) into a clean, modular Pipeline Stage Pattern in `lib/pipeline/`:
    - `lib/pipeline/context.js` (107 lines): context collection, refinement detection, prompt enrichment, multi-turn history pruning, and budget guardrails.
    - `lib/pipeline/candidates.js` (99 lines): parallel fan-out to advisor models, workspace isolation, candidate syntax checks, and test execution gate.
    - `lib/pipeline/questions.js` (79 lines): clarifying questionnaire synthesis branch with transient retry and history logging.
    - `lib/pipeline/fast-mode.js` (100 lines): single-candidate direct bypass, workspace promotion, and live preview generation.
    - `lib/pipeline/peer-critique.js` (113 lines): Consilium Round 2 peer critique, opponent solution synthesis, and re-test gating.
    - `lib/pipeline/multi-judge.js` (37 lines): multi-judge consensus panel execution and budget checkpointing.
    - `lib/pipeline/synthesis.js` (150 lines): judge synthesis prompt building, fallback judge chain execution, and streaming delta dispatch.
    - `lib/pipeline/promotion.js` (114 lines): winning candidate evaluation, workspace promotion, live canvas previews, benchmark report generation, and async history recording.
    - `lib/pipeline/runner.js` (163 lines): lightweight stage coordinator orchestrating the full pipeline lifecycle.
  - Replaced `lib/moa-runner.js` with an 8-line re-export barrel ensuring 100% backward compatibility for all programmatic callers.
- **Dynamic Cordis Service Injection & Resilience** (#274):
  - Reduced static `export const inject` in `lib/index.js` from `['webServer', 'llm', 'sessions', 'tools']` to minimal `['llm']`.
  - Created `lib/services.js` (40 lines) with safe accessor `service(ctx, name)` and `getWebServerPort(ctx)` preventing Cordis Strict Proxy Guard crashes on un-injected properties.
  - Migrated web server surfaces and one-click updater endpoints to dynamic on-demand injection (`ctx.inject(['webServer'], ...)`), enabling graceful degradation and seamless execution in headless environments, CLI scripts, and minimal test runners.
  - Added test suites `test/issue-274-dynamic-injection.test.mjs` and `test/issue-279-pipeline-stages.test.mjs`, extending tests to 321 tests (100% pass rate).

## 0.2.61

### Refactoring & Architecture
- **Decompose `lib/routes.js` into Modular Subrouters** (#273):
  - Split monolithic `lib/routes.js` (586 lines, near 600-line budget limit) into cohesive domain subrouters in `lib/routes/`:
    - `lib/routes/presets.js` (241 lines): `/dsh-moa/status`, `/dsh-moa/models`, `/dsh-moa/presets`, `/dsh-moa/route-preset`.
    - `lib/routes/workbench.js` (197 lines): `/dsh-moa/promote`, `/dsh-moa/diff`, `/dsh-moa/runs/:id/workbench`, `/dsh-moa/runs/:id/workbench/assemble`.
    - `lib/routes/pipeline.js` (91 lines): `/dsh-moa/run`.
    - `lib/routes/history.js` (81 lines): `/dsh-moa/history`, `/dsh-moa/leaderboard`, `/dsh-moa/history/export`.
  - Replaced `lib/routes.js` with a lightweight 21-line dispatcher maintaining 100% backward compatibility for all route registrations and exports.
- **Decompose `lib/file-workspace.js` into Modular Submodules** (#278):
  - Split monolithic `lib/file-workspace.js` (594 lines, near 600-line budget limit) into cohesive domain modules in `lib/workspace/`:
    - `lib/workspace/fs.js` (284 lines): candidate workspace isolation, file blocks extraction, candidate promotion and cleanup.
    - `lib/workspace/scanner.js` (100 lines): project context scanning, file collection, and refinement task detection.
    - `lib/workspace/diff.js` (94 lines): line diff computation and file syntax verification.
    - `lib/workspace/security.js` (80 lines): safe relative path assertions, boundary confinement, and loopback URL checks.
    - `lib/workspace/checkpoint.js` (51 lines): pre-promotion checkpoints with `dsh-time-machine`.
  - Replaced `lib/file-workspace.js` with a 34-line re-export module preserving 100% API compatibility for both internal modules and external consumers.


## 0.2.60

### Bug Fixes
- **Admit Genuine Loopback and In-Process Callers without Session Cookies** (#271, GitHub #2):
  - Fixed a regression from `0.2.53` where non-browser loopback clients (such as adjacent DSH plugins or local CLI callers) calling `POST /dsh-moa/run` were rejected with `401 {"ok":false,"error":"Authentication required"}` when DSH connection service was active.
  - In `lib/access.js` (`getReadRejectionStatus`), verified genuine local socket connections (`127.0.0.1`, `::1`, `localhost`) not forwarded from remote proxies (`!isForwardedRemote`) are admitted directly, preserving connection service session validation for remote and forwarded LAN traffic.
  - Added strict Origin/Host validation preventing cross-origin requests from targeting loopback while permitting valid same-origin test/proxy hosts.
  - Re-exported `runMoAPipeline` in `lib/index.js` enabling programmatic in-process pipeline execution without HTTP transport overhead.
  - Added regression test suite `test/issue-271-loopback-auth.test.mjs` verifying loopback admission, remote LAN 401 rejection, forwarded proxy validation, and in-process export. Full test suite extended to 311 tests (100% pass rate).

## 0.2.59

### Bug Fixes
- **Missing React DevDependencies for Test Suite on Clean Clones** (#268):
  - Added `"react": "^18.3.1"` and `"react-dom": "^18.3.1"` to `devDependencies` in `package.json` and updated `package-lock.json`.
  - Resolved `ERR_MODULE_NOT_FOUND` in test #187 (`test/audit-pack-232.test.mjs`) when running on clean environments lacking global/parent React installations.
  - Satisfies preflight rule #13 (`devDependencies ⊆ peerDependencies`).

### Refactoring & UI Debt
- **Eliminate Color Hardcoding in Workbench Viewer and Prune Dead Exports** (#269):
  - **DSH Theme Parity**: Replaced 21 hardcoded hex (`#...`) and `rgba(...)` color values across `src/client/56-workbench-viewer.js`, `src/client/30-ui-primitives.js`, and `src/client/80-card-aggregator.js` with DSH semantic CSS variables (`var(--dsw-alias-state-...)`, `var(--dsw-alias-label-...)`) and `color-mix(...)`.
  - **Dark Theme Error Badge**: Fixed white/light error badge (`#fee2e2` / `#b91c1c`) blinding users in dark theme by adopting `color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent)` with matching semi-transparent border and semantic text color.
  - **Pruned Dead Exports**: Removed unused synchronous `recordMoaRun` from `lib/history.js` (migrated test callers to non-blocking `recordMoaRunAsync`, freeing 27 lines and bringing `lib/history.js` comfortably down to 567 lines <= 600 limit).
  - **Pruned Uncalled Server Helpers**: Moved test-only `callConfigEquals` from `lib/moa-llm.js` directly into `test/llm-contracts.test.mjs`; integrated `resetMemoryCatalog()` call in `lib/pricing.js` `loadCachedCatalog()` cache-invalidation handler.
  - **Preflight Cleanliness**: Preflight reports `хардкода цветов нет` (0 hardcoded colors) and 0 uncalled exports.

## 0.2.58

### Bug Fixes
- **Normalize Message Content to Content-Block Array for DSH 0.2.x Adapter Compatibility** (#265):
  - **Adapter Contract Compatibility**: Fixed `TypeError: content.some is not a function` (which wraps as `DeepSeek Messages transport failed` in DeepSeek adapter) on DSH 0.2.x (`@deepseek-ai/dsh-llm-pi-ai`, `@deepseek-ai/dsh-llm-deepseek`, etc.) when advisor prompts are sent with string `content`.
  - **Unified Dispatcher Normalization in `lib/moa-llm.js`**: Added `toContentBlocks` and `toLlmMessages` in `createLlmCaller`, automatically normalizing messages across all pipeline phases (`moa-prompts`, `moa-candidates`, `moa-runner`, `moa-workbench`) into standard content-block arrays (`[{ type: 'text', text: '...' }]`) before passing to `prep.stream({ messages })`.
  - **Robust Type Handling**: Normalizer safely handles plain strings, existing content-block arrays, objects (`{ text }` or `{ content }`), empty strings, numbers, and null/undefined values without throw.
  - **Architectural Line Budget**: `lib/moa-llm.js` extended to 188 lines, strictly adhering to the architectural budget ceiling (<= 600 lines).
  - **Regression Test Coverage**: Added contract tests in `test/llm-contracts.test.mjs` verifying message block normalization and adapter `m.content.some(...)` invocation. All 308 tests pass.

## 0.2.57

### Features
- **Interactive Workbench with 1-10 File Scoring, Pick & Mix Selection, Top-Model Glue and Judge Re-Check** (#251):
  - **Candidate File Scoring (1-10)**: Judge evaluates each generated candidate file from 1 to 10 with key pros and cons. Structured parsing supports both JSON code comments and Markdown tables. File scores are recorded in run history and exposed via REST APIs.
  - **Interactive WebUI Matrix**: Added `InteractiveWorkbenchSection` in WebUI displaying candidate files by path with color-coded score badges (green $\ge 8$, amber 5-7, red $< 5$), pros/cons, radio buttons for picking desired files across candidates, and customizable harmonization instructions.
  - **Top-Model Glue Pipeline**: Identifies top reference model from turn ratings and invokes it to harmonize imports, interfaces, contracts, and type declarations into a unified codebase. Glued files are saved to `.moa/<runId>/workbench-glue`.
  - **Judge Re-Audit**: Aggregator/judge performs a final validation audit of the glued composite (checking cross-file imports, contracts, and antipatterns) before promoting files to the project root.
  - **Companion Plugin Integration**: Added links to companion plugin `dsh-time-machine` (https://github.com/goodandready/dsh-time-machine) near settings toggle and in workbench header for safe shadow Git pre-promotion checkpoints.
  - **Dedicated Workbench Module & Strict Server Line Limit**: Factored workbench scoring, top-model glue, judge re-check, and REST routes into `lib/moa-workbench.js` (473 lines). All server files in `lib/*.js` strictly remain $\le 600$ lines.
  - **Regression Test Suite**: Added `test/audit-issue-251.test.mjs` (10 tests) verifying score directives, JSON/table parsing, top-model selection, assemble execution, judge re-audit, schema defaults, and endpoint access control. Full test suite extended to 304 tests with 100% pass rate.

## 0.2.56

### Security
- **Test-Gate Child Process Sandbox Escape Prevention** (#260): Strictly omitted `--allow-child-process` from Node.js permissions when running candidate tests without OS-level container isolation (bubblewrap), preventing untrusted test scripts from spawning child processes with stripped `NODE_OPTIONS` to bypass filesystem boundaries and leak host secrets.
- **Dedicated Sandbox & Evasion Detection Module** (#260): Created `lib/moa-sandbox.js` (287 lines) housing OS sandbox probing (`isOsSandboxAvailable`), permission flags building (`buildPermOpts`), package manager command resolution (`resolveTestCommand`), runtime fence generation (`generateFenceCode`), and environment scrubbing (`getScrubbedEnv`). Reduced `lib/moa-test-gate.js` from 569 to 460 lines (<= 600).
- **Direct Test Runner Command Resolution** (#260): Implemented `resolveTestCommand` mapping `npm test`, `npm run test`, and `pnpm test` directly to the underlying `scripts.test` in `package.json`, enabling test execution under Node permission model without requiring `npm` child process invocation.
- **Fail-Closed Security Environment Defense** (#260): Guarded `child_process` methods in runtime fence with `ERR_ACCESS_DENIED`, and added detection of `NODE_OPTIONS` stripping attempts (`env -u`, `unset NODE_OPTIONS`, `export NODE_OPTIONS=`) in test commands and candidate `package.json`.
- **Comprehensive Regression Suite** (#260): Added `test/audit-issue-260.test.mjs` (6 tests) verifying child process denial, PoC exploit prevention, path containment, and command resolution. Full test suite expanded to 294 tests with 100% pass rate.

## 0.2.55

### Security
- **Fail-Closed DSH Connection Authentication & Reverse-Proxy Defense on All Endpoints** (#257): Guarded all HTTP read-endpoints (`/dsh-moa/status`, `/dsh-moa/models`, `/dsh-moa/presets`, `/dsh-moa/history`, `/dsh-moa/leaderboard`, `/dsh-moa/diff`, `/dsh-moa/history/export`, `/dsh-moa/runs/*`) and write-endpoints with authoritative `assertAuthorizedRequest(req, res, ctx)`. Unauthenticated remote network callers on LAN/WAN receive immediate HTTP 401 (`Authentication required`) or 403 (`Forbidden`), completely preventing leakage of user prompts, agent memory context, workspace filesystem paths, and candidate code solutions.
- **Reverse Proxy Injected AutoAuth Protection** (#257): Implemented `cookieNameForAuthority`, `isLoopbackCookieName`, and `hasClientCredentials` in `lib/access.js`. When requests are forwarded through reverse proxies (e.g. `dsh-lanmode` on port 3080 with `x-forwarded-for`), proxy-injected loopback cookies are excluded from client credential evaluation. Only authentic client session cookies or tokens grant admission.
- **Prefix Route Registration Fix** (#257): Standardized prefix route `/dsh-moa/runs` without trailing slash, ensuring exact and prefix matching in `dsh-host-webserver` functions correctly.
- **Dedicated Access Control Module & Strict Server Line Limits** (#257): Factored authentication evaluation, connection discovery (`getConnection`), `writeJson`, `readBody`, and workspace isolation validation (`isAllowedWorkspace`) into `lib/access.js` (202 lines), keeping `lib/routes.js` at 572 lines and strictly maintaining all server files below the 600-line architectural ceiling.
- **Comprehensive Regression Suite** (#257): Added `test/audit-issue-257.test.mjs` verifying connection service delegation, proxy forwarding rejection, cookie isolation, remote LAN rejection, cross-site CSRF blocking, and authenticated passthrough. Full test suite extended to 288 tests with 100% pass rate.

## 0.2.53

### Security
- **Workspace Boundary Containment & Pre-Promotion Checkpoint Enforcement** (#244): Validated `payload.cwd` in `/dsh-moa/run` against allowed workspaces boundary via `isAllowedWorkspace` and enforced `force: false, checkpoint: true` on pipeline execution to prevent uncheckpointed file overwrites.
- **Fail-Closed CSRF Defense on Socketless Requests** (#244): Strengthened `isSafeWriteRequest` to fail closed when socket remote address is absent.
- **Canonical Path Containment in Directory Cleanup** (#244): Confined `cleanMoaWorkspaces` via `assertPathContained` before recursively removing `.moa` directories.

## 0.2.52

### Fixed
- **Complete Token Accounting for Test Gate Logs and Multi-Judge Panel Post-Panel Abort** (#242): Expanded `calcSynthesisPromptTokens` to support both object and positional signatures while accounting for candidate `testResult.output` logs. Extended `createBudgetAbortPayload` to aggregate tokens and costs across all candidates and multi-judge panel runs.

## 0.2.51

### Fixed
- **Full React Lifecycle Verification for Client Component Hooks** (#187): In `test/audit-pack-232.test.mjs`, upgraded test `#187` from shallow element inspection to complete lifecycle verification of the client component (`MoACard` with `useMoASettings`) executed via React 18 Concurrent Root reconciler (`react-dom/client` `createRoot`) and `React.act`. Verified that component mounting triggers `React.useSyncExternalStore` subscription (`subscribeCount === 1`, 1 active listener in Set) and initial state snapshotting; verified that external store updates trigger React re-renders and re-snapshotting with updated configuration; and verified that component unmount cleanly runs hook cleanup, invoking unsubscribe (`unsubscribeCount === 1`, 0 listeners).

## 0.2.50

### Fixed
- **Filesystem Isolation Defense against Segmented / Computed Shell Evasion in Test Gate** (#161): Hardened `COMPUTED_SHELL_EVASION` regex in both `lib/moa-test-gate.js` and ephemeral preload fence `.moa-fence-*.cjs` to intercept command substitutions (`$(printf ...`, `$(echo ...`, `\`printf ...\``), segmented path concatenation (`printf %s '/' 'mnt'...`), and variable file sinks (`cat "$p"`, `printf ... > "$p"`, `>> "$p"`). Extended `scanPathTokensForLeak` to reconstruct segmented path string arguments assembled via `printf %s` and verify them against `allowedRoots`. Candidate test commands and scripts attempting outside reads or writes are strictly blocked before execution (`FAIL (code 1)`). Server file line count strictly preserved (569 lines <= 600).
- **Elimination of False Positives on Inert Base64 Data in Test Gate** (#225): Removed broad global base64 string decoding from `decodeEscapedStrings`, restricting static string normalization strictly to octal (`\ooo`) and hex (`\xHH`) string escape sequences. Inert base64 data strings (such as `Buffer.from("...", "base64")`) are no longer falsely converted into filesystem path tokens, allowing benign data processing to pass the test gate without compromising runtime path containment enforced by Node.js Permission Model and `.moa-fence-*.cjs`.
- **Elimination of Vacuous Assertions and Hardening of Contract Tests** (#187): In `test/issues-pack-234-236.test.mjs`, removed conditional guard around Fast Mode assertions in test `#215`, unconditionally verifying candidate trimming, single-candidate references, `isFastMode: true`, and non-failure status. Adjusted budget threshold to $0.01 so pipeline legitimately trims to one candidate and exercises direct Fast Mode. In test `#235`, increased history file rows to 160 (exceeding the 100 tail lines window) to guarantee cold fallback execution and verify negative caching. In `test/audit-pack-232.test.mjs`, upgraded test `#187` to load and execute the actual `lib/client.js` bundle, verifying `useSyncExternalStore` contract, store subscription lifecycle, referential stability of snapshots, and React component element validity.
- **Negative Caching and O(1) History Lookup for Missing IDs** (#235): Enhanced `getMoaRunById` in `lib/history.js` with negative caching (`cache.runsById.set(runId, null)`) and a `cache.fullyIndexed` flag set upon cold fallback scanning. Repeated lookups for missing run IDs now return `null` immediately from memory with 0 bytes read and 0 synchronous `readFileSync` calls, eliminating repeated multi-megabyte disk I/O on unindexed IDs. Server file line count strictly maintained at 594 lines (<= 600).

## 0.2.49

### Fixed
- **Strict Loopback Defense for State-Changing Write Endpoints** (#234): In `lib/updater.js`, hardened `isSafeWriteRequest` to unconditionally require a loopback remote address (`!isLoop => return false`). Non-loopback clients attempting to spoof `Origin == Host` (e.g. from local network) are strictly rejected with HTTP 403 on `/dsh-moa/run`, `/dsh-moa/promote`, `/presets`, and `/route-preset`.
- **In-Memory Caching and Tail Reading in History Lookup** (#235): Optimized `getMoaRunById` in `lib/history.js` to reuse `_historyCache` with an in-memory `runsById` map for O(1) repeat retrievals. For large history logs (>64KB), tail lines are read and indexed backwards via `readTailLinesSync` without parsing the entire multi-megabyte file. Preserved strict server line ceiling (593 lines $\le 600$).
- **Cleanup of Stale Archive Artifacts** (#236): Removed 10 obsolete `.tgz` archives (versions 0.2.17 through 0.2.43) from the DEV root workspace.
- **Dynamic Fast Mode Activation on Single-Candidate Budget Trim** (#215): In `lib/moa-runner.js`, when budget guard action `'trim'` reduces reference models to a single candidate and `!curator_synthesis`, `isFastMode` is dynamically set to `true`, directly returning the single model output and avoiding redundant downstream judge execution and empty peer critique.
- **Rate Limit Window Protection on Malformed / Empty Prompts** (#218): Moved `_lastRunTimestamp = now` in `lib/routes.js` after initial prompt validation (`if (!prompt.trim()) return 400`), ensuring invalid or empty requests do not consume the 1000ms cooldown window.
- **Clarification of Functional NLP Intent Classifier Tokens** (#219): Documented in `docs/design/DESIGN.md` that multilingual keyword lists (`fresh` and `mod`) in `isRefinementTask` are functional classifier tokens for detecting task intent on natural language inputs, not UI localization strings.
- **Confirmation of Workspace Path Containment** (#222): Documented in `docs/design/DESIGN.md` that candidate workspace file writes are strictly confined to the project directory via `assertPathContained` and `realpathSync` resolution in `lib/file-workspace.js`, preventing directory traversal and external path leaks.

## 0.2.48

### Fixed
- **Full-Context Synthesis Prompt in Budget Guard** (#158): Reordered pipeline synthesis phase in `lib/moa-runner.js` so that `synthesisPrompt` is materialized before evaluating downstream cost against remaining budget. `calcSynthesisPromptTokens` in `lib/moa-budget.js` incorporates actual test gate candidate output logs (~2035 chars per candidate) and multi-turn merge options. If projected judge execution cost exceeds `max_budget_usd` ($0.002), the pipeline immediately aborts with `createBudgetAbortPayload` without invoking the primary judge or fallback models.
- **Computed Shell & Node.js Evasion Defense in Test Gate** (#161): Added `decodeEscapedStrings(str)` in `lib/moa-test-gate.js` to normalize octal (`\057`), hex (`\x2f`), and base64 strings prior to token leakage scanning and CJS preload injection. Hardened `COMPUTED_SHELL_EVASION` regex and `.moa-fence-*.cjs` monkeypatches across `child_process` and `fs` methods, preventing sandbox breakout through dynamic escape sequences in shell or Node.js.
- **Refined Path Scanner to Eliminate False Positives on Route Literals and Base64 Data** (#225): Tightened `UNIX_ROOT_PREFIX` from broad `/run/user` to `run/(?:user/\d+|systemd|...)`, preventing false positive leak detections on legitimate HTTP route literals like `/run/user`. Restricted `COMPUTED_SHELL_EVASION` to piped shell command execution (`| sh`, `| bash`), allowing safe base64 data decoding (e.g. `result="$(printf T0s= | base64 -d)"`).
- **Comprehensive Regression & Contract Test Suite** (#187): Added `test/audit-pack-232.test.mjs` verifying all 7 boundary probe scenarios from audit #232 alongside real `useSyncExternalStore` contract requirements (referential stability of snapshots, listener subscriptions, and updates). Test suite passes 261/261 tests on Node 22 and 24.

## 0.2.47

### Fixed
- **REST Promote Candidate Version Pinning** (#230): In `POST /dsh-moa/promote`, when `runId` is omitted, the route resolves the latest recorded run and passes `runId: recordedRun.id` to `promoteCandidateWorkspace`, ensuring candidate files from the actual latest execution are promoted rather than legacy files from unversioned directory `.moa/candidate-N`.
- **Safe HTTP Route Literals in Test Gate Path Scanner** (#225): Refined `UNIX_ROOT_PREFIX` in `lib/moa-test-gate.js` and `.moa-fence-*.cjs` so system path checking specifically targets `/run/(?:user|systemd|lock|credentials|secrets|udev|initramfs|mount|shm|dbus|sshd|motd)` instead of all `/run/*` paths, and checks `/Users/(?:[a-zA-Z0-9_-]+)`, eliminating false-positive path leak denials on safe REST route literals like `"/run/job"` and `"/users/me"`.
- **Computed Shell & Node Evasion Prevention in Test Gate** (#161): Added `COMPUTED_SHELL_EVASION` regex intercepting base64 decoding (`base64 -d`), dynamic eval execution (`eval "$(..."`), xxd hex reversal (`xxd -r`), and piped shell commands, while hooking `child_process` and `node:fs` synchronous and asynchronous methods in `.moa-fence-*.cjs` to prevent escaping the workspace sandbox. Also added NVM directory support to allowed read roots for multi-node environments.
- **Full-Context Synthesis Budget Guard & Multi-Judge Capping** (#158): Upfront and phase-by-phase budget guards now accurately account for full context tokens including `judge_criteria` and synthesis template overhead (`calcSynthesisPromptTokens`). Multi-judge panels are capped at 2048 `maxTokens` per judge and budget-checked before fan-out (`runMultiJudgePhase`), preventing cost overflow beyond `max_budget_usd`.
- **Multi-Judge Panel Usage Accounting in Budget Aborts** (#168): Updated `createBudgetAbortPayload` in `lib/moa-budget.js` to preserve and aggregate multi-judge panel token counts and costs (`usage.totalTokens`, `usage.multiJudge`), ensuring reported token metrics accurately reflect all consumed tokens.
- **Memory-Only Settings Persistence Notification** (#213): Added distinct UI feedback `actions.saved_memory_only` ("Saved (in-memory only)" / "Сохранено (только в памяти)" / "已保存（仅内存）") in `useMoASettings` and client locales when server returns `persisted: false`, avoiding misleading "saved" confirmations when configuration is not durably persisted to disk.
- **Comprehensive Audit-47 Regression & Contract Test Suite** (#187): Added `test/re-audit-pack-47.test.mjs` verifying all 7 audit scenarios with 253/253 passing tests across Node 22 and 24, including triple parallel runs.

## 0.2.46

### Fixed
- **Large Diff V8 Call Stack Protection** (#227): Rewrote `computeLineDiff` large file linear fallback (>= 2000 lines) to pre-allocate result arrays and use `Array.prototype.concat` rather than spreading massive arrays into `push(...)`, eliminating `RangeError: Maximum call stack size exceeded` on 150k+ line files.
- **SSRF Redirect Hardening on Checkpoint Endpoint** (#210): Added explicit `redirect: 'error'` to `createPrePromotionCheckpoint` fetch options, preventing HTTP 307/308 redirects from escaping the local loopback boundary.
- **Fail-Closed Candidate Promotion & Workspace Authorization** (#208): In `POST /dsh-moa/promote`, enforced strict fail-closed checks on unrecorded `runId` (404), empty history (400), and caller-supplied `cwd` mismatches against recorded run `cwd` (403), ensuring promotion never writes to unauthorized workspaces.
- **Fail-Closed Candidate Diff on Empty History** (#211): In `GET /dsh-moa/diff`, returned 404 when history is empty or `runId` is unknown, and rejected mismatched query `cwd` with 403, preventing caller-selected directory reads.
- **Judge Fallback Chain Budget Guard Enforcement** (#158): Enforced phase budget check across each judge in `aggregator_fallbacks` before execution; when downstream judge execution cannot fit within remaining budget, expensive fallback models are skipped and the pipeline returns a structured budget abort payload within `max_budget_usd`.
- **Test Gate Route Literal Path Tokenizer Refinement** (#225): Refined `scanPathTokensForLeak` to only treat system root directories (`/home`, `/root`, `/etc`, `/var`, `/tmp`, etc.) as absolute host paths, eliminating false-positive sandbox access denials on safe route string literals (e.g. `"/health"`, `"/api/v1"`).
- **Test Gate Recursive Workspace & Fence Argument Inspection** (#161): Enabled recursive directory scanning (`readdirSync(..., { recursive: true })`) in candidate test staging to inspect nested scripts (e.g. `scripts/payload.sh`), and enhanced the `.moa-fence-*.cjs` security monkeypatch with `scanStringForPaths` to inspect command strings in `cp.spawn`, `cp.exec`, and `cp.spawnSync`.
- **In-Memory Settings Synchronization & Persistence Diagnostics** (#213): Updated in-memory config object in place within `saveConfig` while preserving dynamic getters, and included `persisted: false/true` diagnostic in `POST /dsh-moa/presets` to accurately report whether settings were durably written to a settings service.
- **Contract & Regression Test Suite Expansion** (#187): Added comprehensive `test/re-audit-pack-46.test.mjs` verifying all 9 audit defect scenarios; full test suite passing with 243/243 green tests across Node 22 and Node 24, including triple parallel runs.

## 0.2.45

### Fixed
- **Budget Action 'trim' Round 2 Reassignment Fix** (#224): Resolved a `TypeError: Assignment to constant variable` crash in `lib/moa-runner.js` when `budget_action: 'trim'` skips Round 2 peer critique. Round 2 is now cleanly skipped and pipeline execution proceeds to consensus synthesis within budget.
- **Test Gate Path Tokenizer Sanitization** (#225): Sanitized absolute URL schemes (`http://`, `https://`) and standard module schemes (`node:`, `file:`, `npm:`) in `scanPathTokensForLeak`, preventing false-positive access violations on safe URLs and standard relative package scripts (e.g., `node test/suite.cjs`).
- **Runtime Judge Synthesis Budget Enforcement** (#158): Prevented projected cost overruns in Judge Synthesis under `action: 'trim'`; if downstream judge execution cannot fit within the remaining budget, the pipeline safely terminates with a structured budget abort payload rather than exceeding `max_budget_usd`.
- **Test Gate Process Tree & Nested Script Hardening** (#161): Intercepted nested shell script execution within candidate workspaces and hooked `child_process.spawnSync`, `execSync`, and `exec` inside the ephemeral test gate fence (`.moa-fence-*.cjs`) to prevent sandbox escapes.
- **Space-Safe Path Placeholder Replacement** (#216): Enclosed expanded `{candidateDir}`, `{baseDir}`, and `{stageDir}` placeholders containing whitespace in quotes, preserving single-argument tokenization across test commands.
- **Accurate Peer Critique Error Logging** (#214): Corrected error classification in Round 2 catch block to report provider and critique failures accurately rather than mislabeling them as cost estimation errors.
- **SSRF Protection on Time Machine Endpoint** (#210): Enforced loopback host restrictions on `timeMachineUrl` across `/dsh-moa/run` and `createPrePromotionCheckpoint`, rejecting non-local target URLs.
- **Authorized Workspace Verification on Candidate Diff & Promotion** (#211): Verified that supplied `cwd` matches recorded run `cwd` in `/dsh-moa/diff` and `/dsh-moa/promote`, returning 403 Forbidden on directory mismatches.
- **JSON Payload Cleanup** (#217): Removed unsupported `checkpointFn` deserialization from `POST /dsh-moa/run`.
- **Standard `npm test` Support inside Test Gate** (#206): Enabled `--allow-child-process` with restricted executable roots and isolated `.moa-home`, allowing package managers like npm (`@npmcli/promise-spawn`) to execute local test runners (e.g. `node check.cjs`) without failing with `ERR_ACCESS_DENIED`.
- **Fast Mode Checkpoint Failure Telemetry & History Preservation** (#207): Preserved accumulated candidate token usage, dollar cost, and reference metadata upon promotion/checkpoint failures in fast mode, and persisted failed run records with error details to history rather than resetting usage to zero.
- **Contract & Regression Test Suite Hardening** (#187): Removed swallowed exceptions in test client hooks (`useEffect`) and created `test/re-audit-pack-45.test.mjs` verifying exact auditor reproductions for budget limits, sandbox host escape blocking, standard npm test containment, and fast mode failure usage accounting.

## 0.2.44

### Fixed
- **Fast Mode Checkpoint Failure Propagation** (#201): Fast mode with a single candidate now strictly propagates workspace promotion failures instead of swallowing them, returning a failed pipeline result and HTTP 500 when promotion errors occur.
- **Read-Only GET Diff & Workspace Safety** (#202): Removed filesystem mutation (`unlinkSync`) from candidate path resolution (`resolveCandidateFolder`), preventing unexpected deletion of external `.moa` symlinks during read operations and diff queries.
- **Project Context Budget Guardrails** (#158): Shifted project context collection ahead of upfront budget validation, ensuring large workspace contexts and refined prompts are factored into cost estimation before initiating LLM calls.
- **Test Gate Sandboxing Hardening** (#161): Removed `--allow-child-process` and excluded sensitive user paths (such as `~/.npmrc`) from test gate execution, while adding directory confinement checks to block unauthorized host file execution.
- **Settings Locale Parity** (#175): Replaced raw untranslated error messages in settings persistence with localized keys (`status.error_saving`), ensuring full English and Chinese locale parity.
- **Node 22 Event Loop & Parallel Test Resilience** (#187): Eliminated premature test cancellation under Node 22 (`cancelledByParent`) by keeping candidate timers referenced and actively managed, and isolated temporary pricing cache paths to prevent parallel test runner races.

## 0.2.37

### Fixed
- **DSH 0.2.0-rc.2 Prepared-Call Contract Parity** (#155): Assembled full `LlmCallConfig` (`provider`, `model`, `temperature`, `maxTokens`, `stop`, `reasoningEffort`) prior to `prepareCall` and forwarded `prep.config` to `prep.stream`, satisfying strict `callConfigEquals` validation in DSH 0.2.0-rc.2 while maintaining legacy positional fallback.
- **AbortSignal Stream Interruption & Promotion Guard** (#156): Connected external `signal` to LLM streaming via `combineSignals` (`AbortSignal.any`) and added strict cancellation checks across all phase boundaries in `moa-runner.js`, preventing late workspace writes and file promotions on cancelled turns.
- **Terminal Error & Stream Failure Classification** (#157): Replaced silent acceptance of empty text upon model error with explicit detection of `finish(error)`, `finish(aborted)`, `type: 'error'`, and `EMPTY_RESPONSE`, throwing typed exceptions with original failure codes to trigger retry/fallback policies.
- **Dedicated Timeout & Isolated Controller for Local Fallbacks** (#163): Provided independent timeout budget and fresh `AbortController` linked to the turn signal for each local fallback candidate, resolving an issue where cloud timeouts starved local models of execution time.

### Added
- **Strict Integration Contract Tests** (#187): Added `test/llm-contracts.test.mjs` verifying runtime contracts for prepared calls, in-flight abort propagation, late promotion blockage, stream error chunk classification, and isolated local fallback execution.

## 0.2.36

### Fixed
- **Settings Persistence** (#147): Preserved existing `prices`, `smart_routing_enabled`, and `smart_routing_model` when saving updated presets via `POST /dsh-moa/presets`.
- **Stream Generator Resilience** (#149): Ensured candidate workspaces (`.moa/`) are cleanly removed even if the streaming async generator is cancelled or terminated early, using an internal AbortController with duck-typed signal support.
- **Pricing Catalog Cleanup** (#150, #151): Removed unused static `CACHE_FILE` export and purged non-standard proprietary model entries (`deepseek-v4-flash`, `deepseek-v4-pro`) from `DIRECT_VENDOR_RATES`.
- **Worktree Hygiene** (#152): Removed stale `.worktrees/fix/settings-contract` left behind after PR #145.

### Refactored
- **Core Facade Decoupling** (#148): Extracted Schemastery schemas and `plainConfig` into `lib/moa-schema.js` and LLM dispatcher into `lib/moa-llm.js`, reducing `lib/index.js` from 452 lines to 253 lines (well under the 300-line standard).

## 0.2.34

### Fixed
- **Settings Contract** (#145): Standardized settings schema contract and resolved profile settings box leaks.

## 0.2.33

### Fixed
- **Peer gate on DSH 0.2.0-rc.1** (#58): DSH skips a profile bundle whose `peerDependencies` exclude the running version, so this plugin was absent from the profile with no error in the UI. Every `@deepseek-ai/dsh-*` peer now names both the 0.1.7-rc.2 and 0.2.0-rc.1 lines, because semver does not admit a prerelease of the next minor into a range that does not name it.

Notable changes to `@goodandready/dsh-moa`.

## 0.2.32

### Fixed
- **UI & Web Client Stability**:
  - Fixed runtime `ReferenceError: allModels is not defined` when rendering Fallback Judges in CardAggregator (#137).
  - Corrected `SearchableModelPicker` contract and prop forwarding (`provider`, `model`, `onChange`, `availableModels`, `t`) in fallback judge selector (#137).
  - Fully eliminated proprietary model names (`opencode-go`, `gpt-5.6-sol`, `deepseek-v4-flash`, `codex`) across all `src/client/` fragments and regenerated `lib/client.js` (#138).
- **Core Lifecycle & Session Safety**:
  - Wrapped `agent/pre-step` and `agent/request` listeners in `ctx.effect` to ensure clean unregistration on plugin reload (#139).
  - Added session timer cleanup in `ctx.on('dispose')` to avoid memory and interval leaks (#139).
  - Avoided duplicate `.dsh/.dsh` directory nesting when `DSH_HOME` already ends with `.dsh` in `lib/pricing.js` and `lib/history.js` (#140).
  - Cleaned unused imports (`os`, `runMoAPipeline`, `isSafeWriteRequest` in `lib/index.js`; `join`, `homedir` in `lib/moa-runner.js`) (#142, #130).
- **Context, Streaming & Pricing Accuracy**:
  - Made `maxHistoryTokens` budget active in `pruneMultiTurnMessages` within `lib/moa-context.js` (#129).
  - Accurately aggregated `totalInputTokens` and `totalOutputTokens` in `summarizeMoAUsage` and forwarded to `streamMoATurn` (#141).
  - Removed dead exports and unused `getHistoryFilePath`, `DEFAULT_HISTORY_DIR`, `DEFAULT_HISTORY_FILE` in `lib/history.js` (#128).
- **Test Infrastructure**:
  - Isolated test client builds to temporary destinations in `scripts/build-client.mjs`, avoiding test-time file overwrite races (#127).

## 0.2.30

### Fixed
- **Test History Isolation & Production Clean-Up**:
  - Isolated test suite execution from production `~/.dsh` directory via `DSH_HOME`, `DSH_HISTORY_DIR`, and test environment auto-detection (#132).
  - Cleaned existing production `moa-history.jsonl` of 1007 test runs with backup at `~/.dsh/moa-history.jsonl.bak-audit-clean-20260928` (#132).
  - Added protective regression test verifying real user history is never modified during test runs (#132).
- **Provider Sanitization & Default Model Fallback**:
  - Eliminated hardcoded proprietary models (`opencode-go`, `gpt-5.6-sol`, `grok`, `jev`) from schemas, presets, client and READMEs (#133).
  - Implemented dynamic agent default model fallback for unconfigured model slots (#133).
  - Removed `hermes-agent` keyword from `package.json` (#133).
- **Time-Machine Checkpoint Port Resolution & Safety Guard**:
  - Resolved time-machine checkpoint endpoint dynamically via `ctx.webServer.port` and direct `timeMachineEngine` Cordis service (#131).
  - Eliminated `x-dsh-trusted: 1` header from HTTP checkpoint requests (#131).
  - Blocked candidate file promotion without a verified snapshot unless `force: true` is explicitly passed (#131).
- **Self-Updater Lock Recovery & Concurrency Guard**:
  - Prevented dangling `package.json.lock` by cleaning up dead PID locks on updater timeout (#135).
  - Added PID liveness check returning HTTP 409 Conflict when another plugin installation is in progress (#135).

## 0.2.25

### Fixed
- **Provider-Scoped and Specific Model Rate Resolution**:
  - Refactored `resolveModelRates` in `lib/pricing.js` to eliminate arbitrary substring collision where generic model queries returned rates from unrelated models of the same family (#100).
  - Prioritized exact `fullKey` and exact `model` matches case-insensitively, followed by provider-scoped suffix matches (#100).
  - Implemented candidate scoring prioritizing the requested provider and selecting the longest matching ID for model revisions and variants (#100).
  - Added safe fallback rate when ambiguous queries match multiple distinct models with differing tariffs (#100).
  - Added regression test suite in `test/pricing.test.mjs` verifying exact match priority, revision scoring, and collision prevention (#100).

## 0.2.23

### Fixed
- Settings no longer wait on the removed settingsScope service. The client uses configForms (#105).

## 0.2.22

### Fixed
- **DSH 0.1.7 Settings Architecture Migration**:
  - Completely removed deprecated `sctx.settings.register` API call and masking try/catch block, eliminating boot warnings on `@deepseek-ai/dsh@0.1.7-alpha.1` (#98).
  - Config schema and all editable fields (`enabled`, `default_preset`, `prices`, `presets`) declared `.volatile()` conforming to DSH 0.1.7 `@deepseek-ai/dsh-settings` `volatileForm` specification (#98).
  - Added optional policy hook `settings.configure({ auto: false }, ctx.fiber)` to suppress duplicate auto-generated settings forms in favour of custom interactive plugin cards in `settings.plugin.item` (#98).
  - Decoupled plugin business logic from `settings` service dependency so the plugin runs autonomously in any DSH environment (#98).
  - Added schema validation, in-memory live updates, and DSH settings persistence via `saveConfig` in `POST /dsh-moa/presets` (#98).
  - Added automated test suite `test/dsh-017-settings.test.mjs` verifying schema volatility, absence of legacy register calls, independent startup without settings service, and REST persistence (#98).

## 0.2.21

### Performance & Security
- **In-Memory Leaderboard Aggregation Cache & Chunked History**: Added mtime-invalidated `_historyCache` and `readTailLinesSync` to parse only recent runs in 64 KB chunks backwards from EOF, eliminating event loop blocking and full-file memory allocations on 10MB JSONL logs (#91).
- **LCS Diff Prefix/Suffix Trimming**: Optimized `computeLineDiff` with common prefix/suffix trimming before LCS matrix construction, reducing DP allocation by >99% for localized edits on large files (>2000 lines) and eliminating the full-file replacement fallback (#92).
- **Sandboxed Workspace Path Traversal Sanitization**: Hardened file workspace operations (`writeCandidateWorkspace`, `promoteCandidateWorkspace`, `readCandidateFiles`, `/dsh-moa/diff`) against directory traversal attacks via `isSafeRelativePath` and `assertPathContained` (#93).
- **Immediate Socket Termination on Candidate Timeout**: Added `abortControllers[i].abort()` directly within candidate timeout handlers in `runReferencesParallel` to prevent leaked sockets and wasted token generation (#94).
- **Reactive Preset Leaderboard Filtering in Web UI**: Integrated reactive `useEffect` on `leaderboardPresetFilter` in settings hook, ensuring the leaderboard table updates immediately when switching presets (#95).
- **Concurrent Provider Resolution & Caching**: Parallelized `/dsh-moa/models` queries across providers using `Promise.allSettled` with individual 2s timeouts and 60s in-memory caching (#96).

## 0.2.20

### Added
- **Candidate Diff Viewer**: Interactive side-by-side and unified visual difference inspector (`src/client/55-diff-viewer.js`, `GET /dsh-moa/diff`) comparing proposals from any advisor candidate or the judge's synthesized deliverable, powered by an in-memory LCS line diff algorithm with zero external dependencies (#84).
- **Specialist Candidate Personas (`role_persona`)**: Proposer archetypes (`minimalist`, `robustness`, `performance`, `tester`, `general`) with explicit judge focus awareness during peer review and Round 2 Consilium evaluation (#85).
- **Pre-Promotion Git Checkpoints**: Best-effort automatic shadow Git snapshots via `dsh-time-machine` (`POST /dsh-time-machine/create`) before promoting candidate workspace files to prevent data loss (#86).
- **Modularized Client Architecture**: Decomposed client codebase into 17 single-responsibility modules in `src/client/*.js` with deterministic build script `scripts/build-client.mjs` (`npm run build:client`) and automated build validation (#83).
- **Sanitized Mirror Publication**: Automated GitHub mirror synchronization script `scripts/publish-github.sh` with strict `--check` dry-run validation, enforcing product allowlist and rejecting internal/sensitive files (#81).

## 0.2.19

### Fixed
- **Settings reachable again on the plugin's own page**: the current DSH core
  (0.1.6-alpha.2) renders a plugin's configuration page only for entries registered
  in the plugin-list seat `plugins.item`. The view-aware card is now registered there
  too (`id: 'dsh-moa'`, order 35, static label) — registered on its own rather than
  through the keyed helper, because that seat needs an `id` instead of a `key`; the
  row seat and the legacy card stay as fallbacks.
- The client contract test now expects the three seats in order.

## 0.2.18

### Fixed
- **Settings reachable again**: the card registered into `settings.plugin.item`, a
  slot the current DSH core (0.1.6-alpha.2) no longer renders, so the plugin's
  settings were unreachable. The surface now registers into the Plugins page row
  seat `plugins.row.config`, keyed `@goodandready/dsh-moa#dsh-moa`
  (`rowConfigKey(package, rowId)`): the plugin's row gains a configure control whose
  page is the settings form (`view: 'page'`, expanded and without our card chrome —
  the host page draws the title, icon, crumb and padding) plus a one-line state for
  `view: 'summary'`. The legacy seat stays registered as a fallback for older cores.

### Changed
- `test/client-contract.test.mjs` now expects both seats in order (row seat first)
  and checks the row key.