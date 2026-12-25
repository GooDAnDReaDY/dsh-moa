/**
 * DeepSeek Harness Mixture of Agents (MoA) — Outcome-Aware Autopilot Route
 */

import { getWebServer } from '../services.js'
import { writeJson, assertAuthorizedRequest } from '../access.js'
import { getDefaultOutcomeFile, buildOutcomeAutopilotReport } from '../moa-outcomes.js'

export function registerOutcomeRoutes(ctx, { live }) {
  ctx.effect(() => {
    return getWebServer(ctx)?.register({
      kind: 'exact',
      path: '/dsh-moa/outcomes',
      handler: async (req, res) => {
        if (!assertAuthorizedRequest(req, res, ctx)) return
        if (req.method !== 'GET') return writeJson(res, 405, { ok: false, error: 'GET required' })
        try {
          const u = new URL(req.url || '', 'http://127.0.0.1')
          const prompt = u.searchParams.get('prompt') || ''
          const cfg = typeof live === 'function' ? live() : {}
          const report = buildOutcomeAutopilotReport({
            presets: Array.isArray(cfg?.presets) ? cfg.presets : [],
            prompt,
            filePath: getDefaultOutcomeFile(),
          })
          writeJson(res, 200, { ok: true, ...report })
        } catch (err) {
          writeJson(res, 500, { ok: false, error: err?.message || String(err) })
        }
      },
    })
  }, 'dsh-moa: outcome autopilot route')
}
