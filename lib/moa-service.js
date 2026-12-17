/**
 * Native Cordis Service: ctx.moa
 * Allows in-process MoA consensus pipeline execution and telemetry by peer plugins.
 */

import { emitEvent, MOA_EVENTS } from './events.js'

export class MoaService {
  /**
   * @param {import('@deepseek-ai/cordis').Context} ctx
   * @param {object} [deps={}]
   */
  constructor(ctx, deps = {}) {
    this.ctx = ctx
    this.deps = deps
  }

  get live() {
    return typeof this.deps.live === 'function' ? this.deps.live() : (this.deps.live || {})
  }

  /**
   * Get all active configured presets
   * @returns {Array<object>}
   */
  getPresets() {
    const cfg = this.live
    return Array.isArray(cfg?.presets) ? [...cfg.presets] : []
  }

  /**
   * Get preset by ID or name
   * @param {string} [idOrName]
   * @returns {object|null}
   */
  getPreset(idOrName) {
    const presets = this.getPresets()
    if (!idOrName) return presets[0] || null
    return presets.find((p) => p.id === idOrName || p.name === idOrName) || presets[0] || null
  }

  /**
   * Get historical MoA runs
   * @param {number} [limit=20]
   * @param {number} [offset=0]
   * @returns {object}
   */
  getHistory(limit = 20, offset = 0) {
    const getHistoryFn = this.deps.getMoaHistory
    if (typeof getHistoryFn === 'function') {
      return getHistoryFn(limit, offset)
    }
    return { runs: [], total: 0 }
  }

  /**
   * Resolve best preset for a given user prompt
   * @param {string} prompt
   * @returns {Promise<object>}
   */
  async resolvePresetForPrompt(prompt) {
    const cfg = this.live || {}
    const presets = Array.isArray(cfg.presets) ? cfg.presets : []
    const resolveFn = this.deps.resolvePresetForPrompt
    if (typeof resolveFn === 'function') {
      const activePreset = presets.find((p) => p?.name === (cfg.default_preset || 'default')) || presets[0]
      const routingModel = (cfg.smart_routing_model?.model && cfg.smart_routing_model) ||
        (activePreset?.smart_routing_model?.model && activePreset.smart_routing_model) || null
      const routed = await resolveFn({
        prompt,
        presets,
        defaultPreset: cfg.default_preset || 'default',
        routingModel,
        callLlm: this.deps.callLlm,
        leaderboard: typeof this.deps.getMoaLeaderboard === 'function' ? this.deps.getMoaLeaderboard() : null,
        eloRankingEnabled: activePreset?.elo_ranking_enabled !== false,
        enabled: Boolean(cfg.smart_routing_enabled || presets.some((p) => p?.smart_routing_enabled)),
      })
      const chosen = (routed?.presetName && presets.find((p) => p?.name === routed.presetName || p?.id === routed.presetName)) ||
        routed?.preset || this.getPreset()
      return { ...(routed || {}), preset: chosen }
    }
    return { preset: this.getPreset() }
  }

  /**
   * Run MoA consensus pipeline in-process
   * @param {object} options
   * @returns {Promise<object>}
   */
  async run(options = {}) {
    const runFn = this.deps.runMoAPipeline
    if (typeof runFn !== 'function') {
      throw new Error('[dsh-moa] runMoAPipeline is not available in MoaService')
    }

    const {
      prompt,
      userPrompt,
      messages = [],
      preset: customPreset,
      presetId,
      cwd = process.cwd(),
      signal,
      onProgress,
      onStreamDelta,
      checkpoint,
      force,
      testGateEnabled,
      testCommand,
    } = options

    const effectivePrompt = prompt || userPrompt || (messages[messages.length - 1]?.content) || ''
    if (!effectivePrompt && messages.length === 0) {
      throw new Error('[dsh-moa] prompt or userPrompt is required to run MoA')
    }

    let preset = customPreset
    if (!preset) {
      if (presetId) {
        preset = this.getPreset(presetId)
      } else {
        const routed = await this.resolvePresetForPrompt(effectivePrompt)
        preset = routed?.preset || this.getPreset()
      }
    }

    const cfg = this.live
    return runFn({
      userPrompt: effectivePrompt,
      messages,
      preset,
      callLlm: options.callLlm || this.deps.callLlm,
      cwd,
      prices: options.prices || cfg?.prices || this.deps.prices || {},
      onProgress,
      onStreamDelta,
      signal,
      checkpoint,
      force,
      testGateEnabled,
      testCommand,
      liveCanvas: options.liveCanvas || this.deps.liveCanvas,
      webServerPort: options.webServerPort || this.deps.webServerPort,
      timeMachineEngine: options.timeMachineEngine || this.deps.timeMachineEngine,
      historyFilePath: options.historyFilePath || this.deps.historyFilePath,
      ctx: this.ctx,
    })
  }

  /**
   * Attach listener to MoA events on the underlying Cordis Context
   * @param {string} event
   * @param {Function} listener
   * @returns {Function|undefined}
   */
  on(event, listener) {
    if (typeof this.ctx?.on === 'function') {
      return this.ctx.on(event, listener)
    }
    return undefined
  }

  /**
   * Emit an event on the Cordis event bus
   * @param {string} event
   * @param {any} payload
   */
  emit(event, payload) {
    emitEvent(this.ctx, event, payload)
  }

  /**
   * Validate presets against active LLM providers in ctx.llm
   * @param {Array<object>} [presets]
   * @returns {Promise<object>}
   */
  async validatePresets(presets) {
    const list = presets || this.getPresets()
    const { validateAllPresets } = await import('./moa-model-validator.js')
    return validateAllPresets(list, this.ctx)
  }

  /**
   * Get list of currently active LLM provider names
   * @returns {Promise<Array<string>>}
   */
  async getActiveProviders() {
    const { getActiveLlmProviders } = await import('./moa-model-validator.js')
    const set = await getActiveLlmProviders(this.ctx)
    return Array.from(set)
  }
}
