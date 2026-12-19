import { getWebServer } from '../services.js'
import { bestEffort } from '../best-effort.js'
import { validateAllPresets } from '../moa-model-validator.js'
import { PresetSchema } from '../moa-schema.js'
import { getDirectiveTelemetry } from '../pipeline/runner.js'
import { writeJson, readBody, assertAuthorizedRequest } from '../access.js'
import { isSafeWriteRequest } from '../updater.js'
import { resolvePresetForPrompt } from '../moa-router.js'
import { getCatalogStatus, resetMemoryCatalog, triggerPricingRefresh } from '../pricing.js'
import { getMoaLeaderboard } from '../history.js'

let _modelsCache = { timestamp: 0, models: [] }
const MODELS_CACHE_TTL = 60 * 1000

// The schema keeps every field inside a reactive box; `plainConfig` unwraps it
// for the handler, but the route must not depend on that injection to serve
// valid JSON (#365/#393).
function toPresetArray(value) {
  for (let depth = 0; depth < 4 && value && typeof value === 'object'; depth += 1) {
    if (Array.isArray(value)) return value
    if (typeof value.get === 'function') { value = value.get(); continue }
    if (value.presets !== undefined) { value = value.presets; continue }
    return Object.values(value).filter((item) => item && typeof item === 'object')
  }
  return []
}

export function registerPresetRoutes(ctx, { live, callLlm, saveConfig, Config, plainConfig }) {
ctx.effect(() => {
    return (getWebServer(ctx) || ctx.webServer)?.register({
      kind: 'exact',
      path: '/dsh-moa/status',
      handler: (req, res) => {
        if (!assertAuthorizedRequest(req, res, ctx)) return
        if (req.method !== 'GET') return writeJson(res, 405, { ok: false, error: 'GET required' })
        try {
          const cfg = live()
          // Stale catalog self-heals: a stale status triggers a throttled
          // background refresh so a failed startup fetch doesn't leave the
          // plugin degraded until the next restart (#391)
          if (getCatalogStatus().stale) bestEffort('pricing refresh on stale status', () => triggerPricingRefresh(), ctx?.logger)
          const pricing = getCatalogStatus()
          writeJson(res, 200, {
            ok: true,
            enabled: cfg.enabled !== false,
            defaultPreset: cfg.default_preset || 'default',
            presetsCount: toPresetArray(cfg.presets).length,
            pricing,
            // Last-run judge directive spend: characters/tokens spent on gate
            // directives and what the budget omitted (#370)
            directiveTelemetry: getDirectiveTelemetry(),
          })
        } catch (err) { writeJson(res, 500, { ok: false, error: err?.message || String(err) }) }
      },
    })
  }, 'dsh-moa: status route')


  ctx.effect(() => {
    return (getWebServer(ctx) || ctx.webServer)?.register({
      kind: 'exact',
      auth: 'anonymous',
      path: '/dsh-moa/health',
      handler: (req, res) => {
        if (!assertAuthorizedRequest(req, res, ctx)) return
        if (req.method !== 'GET') return writeJson(res, 405, { ok: false, error: 'GET required' })
        try {
          const cfg = live()
          const pricing = getCatalogStatus()
          writeJson(res, 200, {
            ok: true,
            enabled: cfg.enabled !== false,
            status: pricing.stale ? 'degraded' : 'healthy',
            pricingStale: pricing.stale,
            pricing,
          })
        } catch (err) { writeJson(res, 500, { ok: false, error: err?.message || String(err) }) }
      },
    })
  }, 'dsh-moa: health route')

  // Route: /dsh-moa/models

  ctx.effect(() => {
    return (getWebServer(ctx) || ctx.webServer)?.register({
      kind: 'exact',
      path: '/dsh-moa/models',
      handler: async (req, res) => {
        if (!assertAuthorizedRequest(req, res, ctx)) return
        if (req.method !== 'GET') return writeJson(res, 405, { ok: false, error: 'GET required' })
        if (_modelsCache.models.length > 0 && Date.now() - _modelsCache.timestamp < MODELS_CACHE_TTL) {
          writeJson(res, 200, { ok: true, models: _modelsCache.models, cached: true })
          return
        }

        const result = []
        const seen = new Set()

        const add = (p, m) => {
          if (!p || !m) return
          const key = `${p}:${m}`
          if (!seen.has(key)) {
            seen.add(key)
            result.push({ provider: p, model: m, label: key })
          }
        }

        if (ctx.llm) {
          try {
            if (typeof ctx.llm.listAvailableModels === 'function') {
              const list = await ctx.llm.listAvailableModels()
              for (const item of (list || [])) {
                if (item?.provider && item?.id) add(item.provider, item.id)
              }
            }
          } catch (e) {
            ctx.logger?.warn?.('[dsh-moa] ctx.llm.listAvailableModels error:', e)
          }

          try {
            if (typeof ctx.llm.listConfigurableProviders === 'function') {
              const cProvs = ctx.llm.listConfigurableProviders() || []
              const queries = cProvs.map(async (cp) => {
                const cpId = cp.provider || cp.id
                if (!cpId || typeof ctx.llm.listModels !== 'function') return
                try {
                  const mList = await Promise.race([
                    ctx.llm.listModels(cpId),
                    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000)),
                  ])
                  for (const m of (mList || [])) {
                    const mId = typeof m === 'string' ? m : (m?.id || m?.model || m?.name)
                    if (mId) add(cpId, mId)
                  }
                } catch {
                  /* provider query timeout or error handled best-effort */
                }
              })
              await Promise.allSettled(queries)
            }
          } catch (e) {
            ctx.logger?.warn?.('[dsh-moa] ctx.llm.listConfigurableProviders error:', e)
          }
        }

        // Query settings for configured providers
        try {
          let s = null
          try { s = ctx.get ? ctx.get('settings') : null } catch { s = null }
          const getSetting = (k) => { try { return s?.get?.(k) } catch { return undefined } }

          const def = getSetting('agent-default-model')
          if (def?.provider && def?.model) add(def.provider, def.model)

          const piAi = getSetting('llm-pi-ai')
          for (const [pName, pData] of Object.entries(piAi?.providers || {})) {
            for (const m of (pData?.models || [])) {
              const mId = typeof m === 'string' ? m : (m?.id || m?.model)
              if (mId) add(pName, mId)
            }
          }

          const sync = getSetting('dsh-model-sync')
          for (const [syncProv, syncModels] of Object.entries(sync?.modelCatalogs || {})) {
            for (const m of (syncModels || [])) {
              const mId = typeof m === 'string' ? m : (m?.id || m?.model)
              if (mId) add(syncProv, mId)
            }
          }
        } catch (e) {
          ctx.logger?.warn?.('[dsh-moa] Error reading settings:', e)
        }

        _modelsCache = { timestamp: Date.now(), models: result }
        writeJson(res, 200, { ok: true, models: result })
      },
    })
  }, 'dsh-moa: models route')

  // Route: /dsh-moa/presets

  ctx.effect(() => {
    return (getWebServer(ctx) || ctx.webServer)?.register({
      kind: 'exact',
      path: '/dsh-moa/presets',
      handler: async (req, res) => {
        if (!assertAuthorizedRequest(req, res, ctx)) return
        const cfg = live()
        if (req.method === 'GET') {
          const validation = await bestEffort('validate presets on GET', () => validateAllPresets(toPresetArray(cfg.presets), ctx), ctx?.logger) ?? null
          writeJson(res, 200, {
            ok: true,
            defaultPreset: cfg.default_preset || 'default',
            presets: toPresetArray(cfg.presets),
            prReview: {
              botEnabled: cfg.pr_review_bot_enabled === true,
              strictBlocking: cfg.pr_review_strict_blocking === true,
              allowedRepos: cfg.pr_review_allowed_repos || '',
              giteaUrlConfigured: Boolean(cfg.pr_review_gitea_url),
              giteaTokenConfigured: Boolean(cfg.pr_review_gitea_token),
              webhookSecretConfigured: Boolean(cfg.pr_review_webhook_secret),
            },
            validation,
          })
          return
        }

        if (req.method === 'POST' || req.method === 'PUT') {
          if (!isSafeWriteRequest(req)) {
            writeJson(res, 403, { ok: false, error: 'Forbidden: cross-site request rejected' })
            return
          }
          try {
            const raw = await readBody(req)
            const payload = JSON.parse(raw)
            const TOPLEVEL_CONFIG_KEYS = [
              'enabled', 'default_preset', 'presets', 'prices', 'smart_routing_enabled', 'smart_routing_model',
              'pr_review_bot_enabled', 'pr_review_gitea_url', 'pr_review_gitea_token', 'pr_review_webhook_secret',
              'pr_review_strict_blocking', 'pr_review_allowed_repos',
            ]
            const HANDLED_TOPLEVEL = TOPLEVEL_CONFIG_KEYS
            const presetFlagKeys = new Set(Object.keys(PresetSchema?.dict || PresetSchema?.fields || {}))
            const unknownKeys = Array.isArray(payload)
              ? []
              : Object.keys(payload || {}).filter((k) => !HANDLED_TOPLEVEL.includes(k) && !presetFlagKeys.has(k))
            if (unknownKeys.length > 0) {
              writeJson(res, 400, { ok: false, error: 'Unknown configuration keys: ' + unknownKeys.join(', ') })
              return
            }
            const newConfig = { ...cfg }
            if (typeof payload.enabled === 'boolean') newConfig.enabled = payload.enabled
            if (payload.default_preset) newConfig.default_preset = payload.default_preset
            if (Array.isArray(payload.presets)) newConfig.presets = payload.presets
            for (const key of TOPLEVEL_CONFIG_KEYS) {
              if (key === 'enabled' || key === 'default_preset' || key === 'presets') continue
              if (payload[key] !== undefined) newConfig[key] = payload[key]
            }
            // Preset-scoped top-level keys are applied onto the target preset
            // instead of being silently dropped (#365). A setting must reach
            // the pipeline, which only reads preset.<flag>.
            const targetName = String(payload.default_preset || cfg.default_preset || 'default')
            newConfig.presets = toPresetArray(newConfig.presets)
            let targetIdx = newConfig.presets.findIndex((p) => p && (p.name === targetName || p.id === targetName))
            if (targetIdx < 0) targetIdx = 0
            for (const key of Object.keys(payload || {})) {
              if (HANDLED_TOPLEVEL.includes(key)) continue
              if (newConfig.presets[targetIdx]) newConfig.presets[targetIdx][key] = payload[key]
            }

            // Validate the merged payload through the plugin schema before it
            // reaches the settings storage: malformed payloads must be
            // rejected with 400 instead of being persisted.
            let validated
            try {
              validated = Config(structuredClone(newConfig))
            } catch (verr) {
              writeJson(res, 400, { ok: false, error: 'Invalid presets payload: ' + (verr?.message || String(verr)) })
              return
            }

            // Persist via saveConfig (in-memory and DSH profile settings)
            let persistResult
            if (typeof saveConfig === 'function') {
              try { persistResult = await saveConfig(validated) }
              catch (perr) { return writeJson(res, 500, { ok: false, error: 'Settings persistence failed: ' + (perr?.message || String(perr)) }) }
            }

            // Prices changed: drop the cached catalog so the next status call
            // reflects the new override instead of a stale snapshot (#396).
            if (payload.prices !== undefined) {
              resetMemoryCatalog()
              bestEffort('pricing refresh after price update', () => triggerPricingRefresh(), ctx?.logger)
            }

            const unwrapped = typeof plainConfig === 'function' ? plainConfig(validated) : validated
            const validation = await bestEffort('validate presets on write', () => validateAllPresets(unwrapped.presets || [], ctx), ctx?.logger) ?? null
            writeJson(res, 200, {
              ok: true,
              persisted: persistResult?.persisted ?? false,
              enabled: unwrapped.enabled !== false,
              defaultPreset: unwrapped.default_preset,
              presets: toPresetArray(unwrapped.presets),
              prReview: {
                botEnabled: unwrapped.pr_review_bot_enabled === true,
                strictBlocking: unwrapped.pr_review_strict_blocking === true,
                allowedRepos: unwrapped.pr_review_allowed_repos || '',
                giteaUrlConfigured: Boolean(unwrapped.pr_review_gitea_url),
                giteaTokenConfigured: Boolean(unwrapped.pr_review_gitea_token),
                webhookSecretConfigured: Boolean(unwrapped.pr_review_webhook_secret),
              },
              validation,
            })
          } catch (err) { writeJson(res, 400, { ok: false, error: err?.message || String(err) }) }
          return
        }

        writeJson(res, 405, { ok: false, error: 'Method Not Allowed' })
      },
    })
  }, 'dsh-moa: presets route')

  // Route: /dsh-moa/history (#9)

  ctx.effect(() => {
    return (getWebServer(ctx) || ctx.webServer)?.register({
      kind: 'exact',
      path: '/dsh-moa/route-preset',
      handler: async (req, res) => {
        if (!assertAuthorizedRequest(req, res, ctx)) return
        if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'POST required' })
        if (!isSafeWriteRequest(req)) {
          writeJson(res, 403, { ok: false, error: 'Forbidden: cross-site request rejected' })
          return
        }
        try {
          const cfg = live()
          if (cfg.enabled === false) {
            writeJson(res, 400, { ok: false, error: 'MoA is disabled in settings' })
            return
          }
          const raw = await readBody(req)
          const body = JSON.parse(raw || '{}')
          const prompt = body?.prompt || ''
          const presetList = toPresetArray(cfg.presets)
          const activePreset = presetList.find((p) => p.name === (cfg.default_preset || 'default')) || presetList[0]
          const routingModel = (activePreset?.smart_routing_model?.model && activePreset.smart_routing_model)
            || (cfg.smart_routing_model?.model && cfg.smart_routing_model) || activePreset?.smart_routing_model || cfg.smart_routing_model
          const result = await resolvePresetForPrompt({
            prompt,
            presets: toPresetArray(cfg.presets),
            defaultPreset: cfg.default_preset || 'default',
            routingModel,
            callLlm,
            leaderboard: getMoaLeaderboard(),
            eloRankingEnabled: activePreset?.elo_ranking_enabled !== false,
            enabled: cfg.enabled !== false,
          })
          writeJson(res, 200, { ok: true, ...result })
        } catch (err) { writeJson(res, 500, { ok: false, error: err?.message || String(err) }) }
      },
    })
  }, 'dsh-moa: route preset endpoint')
}
