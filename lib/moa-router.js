import { selectBestPresetByElo } from './moa-elo.js'
/**
 * Smart Preset Router for Mixture of Agents (MoA).
 * Supports heuristic keyword classification and optional LLM zero-shot routing.
 */

const INTENT_RULES = [
  { preset: 'security-audit', regex: /\b(security|vulnerability|exploit|cve|xss|injection|sanitize|threat|auth|permission|secret)\b/i },
  { preset: 'bug-hunter', regex: /\b(bug|fix|error|crash|exception|regression|reproduce|broken|fail|issue)\b/i },
  { preset: 'refactor-cleanup', regex: /\b(refactor|clean|simplify|ponytail|yagni|prune|dedup|modular|dead\s*code)\b/i },
  { preset: 'code-review', regex: /\b(review|critique|audit|pr|pull\s*request|diff|inspect|check\s*code)\b/i },
  { preset: 'frontend-ui', regex: /\b(frontend|ui|css|html|react|vue|tailwind|styling|styles?|stylesheet|component|button|layout|page|landing|modal)\b/i },
  { preset: 'deep-architect', regex: /\b(architect|distributed|system|microservice|database|scalab|pipeline|infra|schema)\b/i },
  { preset: 'math-logic', regex: /\b(math|algorithm|proof|matrix|calc|complexity|combinatorics|graph|tree|dynamic\s*programming)\b/i },
  { preset: 'creative-brainstorm', regex: /\b(brainstorm|idea|concept|creative|alternative|options|feature\s*idea)\b/i },
  { preset: 'fast', regex: /\b(quick|fast|brief|summary|one-line|short|tldr)\b/i },
]

/**
 * Fast keyword-based intent classification.
 */
export function classifyPromptIntent(prompt = '') {
  if (!prompt || typeof prompt !== 'string') return null
  const text = prompt.trim()
  for (const rule of INTENT_RULES) {
    if (rule.regex.test(text)) {
      return rule.preset
    }
  }
  return null
}

/**
 * Resolves the optimal preset for a given user prompt.
 */
export async function resolvePresetForPrompt(arg1 = {}, arg2, arg3, arg4 = {}) {
  const isPositional = typeof arg1 === "string"
  const prompt = isPositional ? arg1 : (arg1.prompt || "")
  const presets = isPositional ? (arg2 || []) : (arg1.presets || [])
  const defaultPreset = isPositional ? (arg3 || "default") : (arg1.defaultPreset || "default")
  const opts = isPositional ? (arg4 || {}) : arg1
  const routingModel = opts.routingModel || null
  const callLlm = opts.callLlm || null
  const enabled = Boolean(opts.enabled ?? opts.smartRoutingEnabled ?? false)
  const timeoutMs = opts.timeoutMs ?? 2000
  const leaderboard = opts.leaderboard || null
  const eloRankingEnabled = opts.eloRankingEnabled !== false
  const availableNames = (presets || []).map((p) => p.name).filter(Boolean)
  const safeDefault = availableNames.includes(defaultPreset) ? defaultPreset : (availableNames[0] || 'default')

  if (!enabled || !prompt || typeof prompt !== 'string') {
    return { presetName: safeDefault, reason: 'default', isAutoRouted: false }
  }

  // 1. If LLM routing model is configured and callable, run fast zero-shot classifier
  if (routingModel?.provider && routingModel?.model && typeof callLlm === 'function') {
    try {
      const systemPrompt = `You are the MoA Preset Router. Given user prompt, classify which preset is best suited.
Available presets: ${availableNames.join(', ')}
Respond with ONLY the chosen preset name and nothing else.`

      const abortCtrl = new AbortController()
      const timer = setTimeout(() => abortCtrl.abort(), timeoutMs)
      timer.unref?.()

      const res = await callLlm({
        provider: routingModel.provider,
        model: routingModel.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: prompt.slice(0, 500) },
        ],
        temperature: 0.1,
        maxTokens: 30,
        signal: abortCtrl.signal,
      })
      clearTimeout(timer)

      const rawChoice = typeof res === 'string' ? res : (res?.content || res?.text || '')
      const match = availableNames.find((name) => new RegExp(`\\b${name}\\b`, 'i').test(rawChoice))
      if (match) {
        return {
          presetName: match,
          reason: 'llm_classifier',
          routerModel: `${routingModel.provider}:${routingModel.model}`,
          isAutoRouted: true,
        }
      }
    } catch {
      // Fallback silently to heuristic rules on timeout or network error
      void 0
    }
  }

  // 1.5. Active Learning Elo Leaderboard routing (#249)
  if (leaderboard && eloRankingEnabled) {
    const eloChoice = selectBestPresetByElo(prompt, presets, leaderboard)
    if (eloChoice && availableNames.includes(eloChoice.presetName)) {
      return {
        presetName: eloChoice.presetName,
        reason: "elo_active_learning",
        category: eloChoice.category,
        avgElo: eloChoice.avgElo,
        isAutoRouted: true,
      }
    }
  }

  // 2. Keyword heuristic classifier
  const heuristic = classifyPromptIntent(prompt)
  if (heuristic && availableNames.includes(heuristic)) {
    return {
      presetName: heuristic,
      reason: 'keyword_heuristic',
      isAutoRouted: true,
    }
  }

  // 3. Fallback to default
  return { presetName: safeDefault, reason: 'default_fallback', isAutoRouted: false }
}
/**
 * Deterministic task-complexity estimate for the `auto` profile (#389).
 * Returns { score (0..1), signals: string[] } - the score maps to a quality
 * profile via the measured thresholds recorded in docs/design/DESIGN.md:
 *   < 0.35 -> fast, 0.35..0.7 -> balanced, > 0.7 -> deep.
 *
 * Signals (each contributes a bounded weight):
 * - prompt length (long specs carry more context and ambiguity)
 * - explicit file references (@files, file=, path-like tokens)
 * - multi-part requests (numbered steps, conjunctions)
 * - hard-engineering markers (refactor, architecture, distributed, ...)
 * - brevity (short prompts score toward the fast profile)
 */
export function estimateTaskComplexity(prompt = '') {
  const text = String(prompt || '')
  const signals = []
  let score = 0.2 // neutral floor: an unknown prompt is not automatically cheap

  if (text.length <= 0) return { score: 0, signals: ['empty'] }

  if (text.length > 2400) { score += 0.25; signals.push('long-spec') }
  else if (text.length > 900) { score += 0.12; signals.push('medium-spec') }
  else if (text.length < 120) { score -= 0.1; signals.push('short-prompt') }

  const fileMentions = (text.match(/@[\w./-]+|file=/g) || []).length
    + (text.match(/(?:^|\s)(?:[\w./-]+\/){1,4}[\w.-]+\.[a-z]{1,4}\b/gi) || []).length
  if (fileMentions >= 3) { score += 0.3; signals.push(`files:${fileMentions}`) }
  else if (fileMentions > 0) { score += 0.15; signals.push(`files:${fileMentions}`) }

  const numberedSteps = (text.match(/^\s*\d+[.)]\s/gm) || []).length
  if (numberedSteps >= 3) { score += 0.15; signals.push('multi-step') }

  const hardMarkers = (text.match(/\b(refactor|architecture|distributed|scalab\w*|migration|microservice\w*|database schema|multi-?file|rewrite|ported?|optimize)\b/gi) || []).length
  if (hardMarkers >= 3) { score += 0.22; signals.push('hard-markers') }
  else if (hardMarkers >= 1) { score += 0.1; signals.push('hard-marker') }

  const ambiguity = (text.match(/\b(maybe|or something|whatever|not sure|ideally|somehow)\b/gi) || []).length
  if (ambiguity >= 1) { score += 0.1; signals.push('ambiguous') }

  return { score: Math.max(0, Math.min(1, Number(score.toFixed(2)))), signals }
}

/**
 * Maps a complexity estimate to a concrete quality profile (#389).
 * Escalation prefers fast/balanced/deep when present in the configured
 * presets; otherwise it keeps the `auto` preset object as a safe fallback
 * (its composition mirrors balanced).
 */
export function resolveAutoProfile(complexity, presets = [], autoPreset = null) {
  const score = complexity?.score ?? 0
  const byName = new Map((presets || []).map((p) => [p.name, p]))
  const target = score < 0.35 ? 'fast' : score <= 0.7 ? 'balanced' : 'deep'
  const escalated = byName.get(target)
  if (escalated) return escalated
  if (score > 0.7) return byName.get('deep-reasoning') || autoPreset || null
  return autoPreset || byName.get('default') || null
}
