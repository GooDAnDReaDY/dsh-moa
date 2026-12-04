import z from '@deepseek-ai/schemastery'

// Ensure .volatile() helper exists on Schemastery schema prototype
try {
  const schemaProto = Object.getPrototypeOf(z.boolean())
  if (schemaProto && typeof schemaProto.volatile !== 'function') {
    schemaProto.volatile = function () {
      return typeof this.extra === 'function' ? this.extra('volatile', true) : this
    }
  }
} catch {
  // safe fallback
}

export const PriceRow = z.object({
  input: z.number().default(0),
  output: z.number().default(0),
  cacheHit: z.number().default(0),
})

export const ModelSlotSchema = z.object({
  provider: z.string().default(''),
  model: z.string().default(''),
  role_persona: z.string().default(''),
  temperature: z.number().default(-1),
})

export const PresetSchema = z.object({
  name: z.string(),
  enabled: z.boolean().default(true),
  ask_clarifying_questions: z.boolean().default(true),
  curator_synthesis: z.boolean().default(false),
  stream_aggregator: z.boolean().default(true),
  quorum_enabled: z.boolean().default(false),
  grace_period_sec: z.number().default(10),
  reference_models: z.array(ModelSlotSchema).default([]),
  aggregator: ModelSlotSchema.default({ provider: '', model: '' }),
  aggregator_fallbacks: z.array(ModelSlotSchema).default([]),
  reference_temperature: z.number().default(0.6),
  aggregator_temperature: z.number().default(0.4),
  reference_timeout_sec: z.number().default(60),
  aggregator_timeout_sec: z.number().default(180),
  blind_evaluation: z.boolean().default(false),
  peer_critique_enabled: z.boolean().default(false),
  critique_guard_mode: z.string().default('compete'),
  allow_candidate_override: z.boolean().default(false),
  max_tokens: z.number().default(4096),
  judge_criteria: z.string().default(''),
  test_gate_enabled: z.boolean().default(false),
  test_command: z.string().default(''),
  test_gate_timeout_sec: z.number().default(15),
  multi_judge_enabled: z.boolean().default(false),
  judge_models: z.array(ModelSlotSchema).default([]),
  judge_voting_strategy: z.string().default('majority'),
  composite_merge_enabled: z.boolean().default(false),
  smart_routing_enabled: z.boolean().default(false),
  smart_routing_model: ModelSlotSchema.default({ provider: '', model: '' }),
  budget_guard_enabled: z.boolean().default(false),
  max_budget_usd: z.number().default(0),
  budget_action: z.string().default('trim'),
  temperature_gradient_enabled: z.boolean().default(false),
  multi_turn_enabled: z.boolean().default(true),
  report_generation_enabled: z.boolean().default(false),
  local_fallback_enabled: z.boolean().default(false),
  local_fallback_models: z.array(ModelSlotSchema).default([]),
  interactive_workbench_enabled: z.boolean().default(false),
  uncertainty_scoring_enabled: z.boolean().default(false),
  subagent_swarm_enabled: z.boolean().default(false),
  adaptive_personas_enabled: z.boolean().default(false),
  quota_aware_balancing_enabled: z.boolean().default(false),
  self_healing_enabled: z.boolean().default(false),
  self_healing_max_retries: z.number().default(2),
  self_healing_command: z.string().default("npm test"),
  visual_moa_enabled: z.boolean().default(false),
  elo_ranking_enabled: z.boolean().default(true),
  ast_composite_merge_enabled: z.boolean().default(false),
  speculative_moa_enabled: z.boolean().default(false),
  speculative_draft_model: ModelSlotSchema.default({ provider: "", model: "" }),
  adversarial_tdd_enabled: z.boolean().default(false),
  local_preflight_check: z.boolean().default(true),
  early_exit_consensus_enabled: z.boolean().default(false),
  early_exit_threshold: z.number().default(0.95),
  context_pruning_enabled: z.boolean().default(true),
  context_pruning_diff_lines: z.number().default(5),
  semantic_cache_enabled: z.boolean().default(false),
  semantic_cache_ttl_hours: z.number().default(168),
  self_consistency_enabled: z.boolean().default(false),
  self_consistency_samples: z.number().default(3),
  self_consistency_temperatures: z.array(z.number()).default([0.2, 0.6, 0.9]),
  escalation_policy: z.string().default('single'),
  escalation_disagreement_threshold: z.number().default(0.40),
  escalation_judge: ModelSlotSchema.default({ provider: '', model: '' }),
  stack_aware_personas_enabled: z.boolean().default(false),
  developer_preferences_enabled: z.boolean().default(false),
  security_gate_enabled: z.boolean().default(false),
  security_gate_strict_veto: z.boolean().default(true),
  cove_verification_enabled: z.boolean().default(false),
  cove_max_questions: z.number().default(5),
  profiler_gate_enabled: z.boolean().default(false),
  profiler_iterations: z.number().default(100),
  profiler_timeout_ms: z.number().default(2000),
  mutation_testing_enabled: z.boolean().default(false),
  min_mutation_score: z.number().default(0.70),
  hybrid_edge_privacy_enabled: z.boolean().default(false),
  cloud_judge_sanitization_enabled: z.boolean().default(true),
  redact_paths: z.boolean().default(true),
  redact_secrets: z.boolean().default(true),
  redact_ips: z.boolean().default(true),
  speculative_draft_enabled: z.boolean().default(false),
  speculative_block_size: z.number().default(256),
  pareto_slider_enabled: z.boolean().default(false),
  pareto_slider_position: z.number().default(50),
  hard_budget_guard_enabled: z.boolean().default(false),
  hard_budget_limit_usd: z.number().default(0.02),
  hard_budget_policy: z.string().default('auto_downgrade'),
  rebuttal_debate_enabled: z.boolean().default(false),
  rebuttal_rounds: z.number().default(1),
  rebuttal_max_critique_tokens: z.number().default(1024),
  embedding_clustering_enabled: z.boolean().default(false),
  embedding_consensus_threshold: z.number().default(0.88),
  fallback_to_judge_on_split: z.boolean().default(true),
  git_tournament_enabled: z.boolean().default(false),
  git_tournament_command: z.string().default('npm test'),
  git_tournament_timeout_sec: z.number().default(30),
  council_arbitration_enabled: z.boolean().default(false),
  council_weight_architect: z.number().default(35),
  council_weight_security: z.number().default(35),
  council_weight_minimalist: z.number().default(30),
  benchmark_suite_enabled: z.boolean().default(false),
  benchmark_max_cases: z.number().default(5),
  benchmark_eval_timeout_sec: z.number().default(30),
  pr_review_bot_enabled: z.boolean().default(false),
  pr_review_gitea_token: z.string().default(''),
  pr_review_webhook_secret: z.string().default(''),
  pr_review_strict_blocking: z.boolean().default(false),
  pr_review_allowed_repos: z.string().default('goodandready/dsh-moa'),
  enable_ecosystem_context: z.boolean().default(true),
  sync_with_memory_brain: z.boolean().default(true),
  knowledge_path: z.string().default(''),
  multi_column_stream_enabled: z.boolean().default(true),
  ast_heatmap_enabled: z.boolean().default(true),
})

/**
 * Global (non-preset) configuration keys. Preset-scoped parameters live
 * exclusively inside PresetSchema entries of cfg.presets - a setting must
 * have exactly one owner (#365). Global keys are those actually consumed
 * outside the preset: master switch, active preset, smart routing defaults,
 * pricing overrides, PR review bot credentials and ecosystem toggles.
 */
export const Config = z.object({
  enabled: z.boolean().default(true).volatile(),
  default_preset: z.string().default('default').volatile(),
  smart_routing_enabled: z.boolean().default(false).volatile(),
  smart_routing_model: ModelSlotSchema.default({ provider: '', model: '' }).volatile(),
  prices: z.dict(PriceRow).default({}).volatile(),
  presets: z.array(PresetSchema).default([
    {
      name: 'default',
      enabled: true,
      ask_clarifying_questions: true,
      reference_models: [
        { provider: '', model: '', role_persona: 'proposer' },
        { provider: '', model: '', role_persona: 'challenger' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.6,
      aggregator_temperature: 0.4,
      max_tokens: 4096,
      judge_criteria: '',
      context_pruning_enabled: true,
      context_pruning_diff_lines: 5,
      semantic_cache_enabled: false,
      semantic_cache_ttl_hours: 168,
    },
    {
      name: 'fast',
      enabled: true,
      ask_clarifying_questions: false,
      reference_models: [
        { provider: '', model: '', role_persona: 'fast' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.6,
      aggregator_temperature: 0.2,
      max_tokens: 4096,
      judge_criteria: '',
      context_pruning_enabled: true,
      context_pruning_diff_lines: 5,
      semantic_cache_enabled: false,
      semantic_cache_ttl_hours: 168,
    },
    {
      name: 'deep-reasoning',
      enabled: true,
      ask_clarifying_questions: true,
      reference_models: [
        { provider: '', model: '', role_persona: 'architect' },
        { provider: '', model: '', role_persona: 'critic' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.6,
      aggregator_temperature: 0.2,
      max_tokens: 8192,
      judge_criteria: '',
    },
    {
      name: 'balanced',
      enabled: true,
      ask_clarifying_questions: true,
      reference_models: [
        { provider: '', model: '', role_persona: 'proposer' },
        { provider: '', model: '', role_persona: 'challenger' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.6,
      aggregator_temperature: 0.4,
      max_tokens: 4096,
      judge_criteria: '',
      peer_critique_enabled: false,
      blind_evaluation: false,
      context_pruning_enabled: true,
      context_pruning_diff_lines: 5,
      semantic_cache_enabled: false,
      semantic_cache_ttl_hours: 168,
    },
    {
      name: 'deep',
      enabled: true,
      ask_clarifying_questions: true,
      reference_models: [
        { provider: '', model: '', role_persona: 'proposer' },
        { provider: '', model: '', role_persona: 'challenger' },
        { provider: '', model: '', role_persona: 'minimalist' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.6,
      aggregator_temperature: 0.2,
      max_tokens: 8192,
      judge_criteria: 'Demand verified edge cases, honest uncertainty marking and no placeholder code.',
      peer_critique_enabled: false,
      security_gate_enabled: true,
      context_pruning_enabled: true,
      context_pruning_diff_lines: 5,
      semantic_cache_enabled: false,
      semantic_cache_ttl_hours: 168,
    },
    {
      name: 'code-review',
      enabled: true,
      ask_clarifying_questions: true,
      reference_models: [
        { provider: '', model: '', role_persona: 'reviewer' },
        { provider: '', model: '', role_persona: 'minimalist' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.4,
      aggregator_temperature: 0.2,
      max_tokens: 4096,
      judge_criteria: 'Prioritize correctness, maintainability and adherence to existing project conventions.',
      peer_critique_enabled: true,
      blind_evaluation: true,
    },
    {
      name: 'security-audit',
      enabled: true,
      ask_clarifying_questions: true,
      reference_models: [
        { provider: '', model: '', role_persona: 'security' },
        { provider: '', model: '', role_persona: 'minimalist' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.3,
      aggregator_temperature: 0.2,
      max_tokens: 4096,
      judge_criteria: 'Zero-trust review: validate input handling, auth boundaries, secret hygiene and injection resistance.',
      peer_critique_enabled: true,
      blind_evaluation: true,
      security_gate_enabled: true,
    },
    {
      name: 'bug-hunter',
      enabled: true,
      ask_clarifying_questions: false,
      reference_models: [
        { provider: '', model: '', role_persona: 'bug-hunter' },
        { provider: '', model: '', role_persona: 'challenger' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.5,
      aggregator_temperature: 0.2,
      max_tokens: 4096,
      judge_criteria: 'Root-cause analysis first; verify edge cases and regression paths before proposing fixes.',
      adversarial_tdd_enabled: true,
    },
    {
      name: 'refactor-cleanup',
      enabled: true,
      ask_clarifying_questions: false,
      reference_models: [
        { provider: '', model: '', role_persona: 'minimalist' },
        { provider: '', model: '', role_persona: 'refactorer' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.4,
      aggregator_temperature: 0.2,
      max_tokens: 4096,
      judge_criteria: 'Preserve behavior, remove dead code and overengineering, prefer standard library solutions.',
      peer_critique_enabled: true,
    },
    {
      name: 'frontend-ui',
      enabled: true,
      ask_clarifying_questions: false,
      reference_models: [
        { provider: '', model: '', role_persona: 'ui-engineer' },
        { provider: '', model: '', role_persona: 'a11y' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.6,
      aggregator_temperature: 0.3,
      max_tokens: 8192,
      judge_criteria: 'Responsive layout, accessibility semantics and consistent design tokens are mandatory.',
      visual_moa_enabled: true,
    },
    {
      name: 'deep-architect',
      enabled: true,
      ask_clarifying_questions: true,
      reference_models: [
        { provider: '', model: '', role_persona: 'architect' },
        { provider: '', model: '', role_persona: 'security' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.5,
      aggregator_temperature: 0.2,
      max_tokens: 8192,
      judge_criteria: 'Evaluate scalability, failure modes and data boundaries before accepting a design.',
      peer_critique_enabled: true,
    },
    {
      name: 'math-logic',
      enabled: true,
      ask_clarifying_questions: false,
      reference_models: [
        { provider: '', model: '', role_persona: 'mathematician' },
        { provider: '', model: '', role_persona: 'verifier' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.2,
      aggregator_temperature: 0.1,
      max_tokens: 8192,
      judge_criteria: 'Demand rigorous proofs or executable checks; reject hand-wavy arguments.',
      self_consistency_enabled: true,
    },
    {
      name: 'auto',
      enabled: true,
      ask_clarifying_questions: true,
      reference_models: [
        { provider: '', model: '', role_persona: 'proposer' },
        { provider: '', model: '', role_persona: 'challenger' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.6,
      aggregator_temperature: 0.4,
      max_tokens: 4096,
      judge_criteria: '',
      peer_critique_enabled: false,
      context_pruning_enabled: true,
      context_pruning_diff_lines: 5,
    },
    {
      name: 'creative-brainstorm',
      enabled: true,
      ask_clarifying_questions: false,
      reference_models: [
        { provider: '', model: '', role_persona: 'divergent' },
        { provider: '', model: '', role_persona: 'synthesizer' },
      ],
      aggregator: { provider: '', model: '' },
      reference_temperature: 0.9,
      aggregator_temperature: 0.6,
      max_tokens: 4096,
      judge_criteria: 'Favor genuinely divergent options with concrete next steps over safe repetition.',
    },
  ]).volatile(),
  pr_review_bot_enabled: z.boolean().default(false).volatile(),
  pr_review_gitea_url: z.string().default('').volatile(),
  pr_review_gitea_token: z.string().default('').volatile(),
  pr_review_webhook_secret: z.string().default('').volatile(),
  pr_review_strict_blocking: z.boolean().default(false).volatile(),
  pr_review_allowed_repos: z.string().default('goodandready/dsh-moa').volatile(),
  enable_ecosystem_context: z.boolean().default(true).volatile(),
  sync_with_memory_brain: z.boolean().default(true).volatile(),
})

export function plainConfig(value) {
  if (value && typeof value === 'object' && typeof value.get === 'function') {
    return plainConfig(value.get())
  }
  if (Array.isArray(value)) {
    return value.map(plainConfig)
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, plainConfig(child)])
    )
  }
  return value
}

/**
 * Names of the fields declared by a schemastery object schema. Portable across
 * the real schemastery (`schema.dict`) and the harness stub (`schema.fields`).
 */
export function schemaFieldNames(schema) {
  const dict = schema?.dict || schema?.fields || {}
  return new Set(Object.keys(dict))
}

/**
 * Strips keys that the current Config schema does not declare. The DSH host
 * validates every persisted namespace key against the plugin schema and rejects
 * a replace when an undeclared (hence non-volatile) key is present, so legacy
 * top-level flags stored by older plugin versions must be dropped before
 * settings.replace (#365 migration).
 *
 * @param {Record<string, unknown>} plain - plain config object
 * @param {object} [schema] - schema to sanitize against (defaults to Config)
 * @returns {Record<string, unknown>}
 */
export function sanitizeToSchemaKeys(plain, schema = Config) {
  if (!plain || typeof plain !== 'object' || Array.isArray(plain)) return plain
  const allowed = schemaFieldNames(schema)
  return Object.fromEntries(Object.entries(plain).filter(([key]) => allowed.has(key)))
}
