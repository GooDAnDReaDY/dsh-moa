/**
 * DeepSeek Harness Mixture of Agents (MoA) — Headless Structured Tool API
 *
 * POST /dsh-moa/tool/run accepts the same JSON contract as the Cordis
 * `moa_run` tool for CI/headless callers. Fail-closed auth, CSRF/write guards
 * and workspace containment mirror the existing /dsh-moa/run endpoint.
 */

import { getWebServer } from '../services.js'
import { writeJson, readBody, assertAuthorizedRequest } from '../access.js'
import { isSafeWriteRequest } from '../updater.js'
import { invokeMoA } from '../moa-invoke.js'
import { MOA_TOOL_NAME, MOA_TOOL_DESCRIPTION, MOA_TOOL_PARAMETERS, MOA_TOOL_OUTPUT_SCHEMA } from '../moa-tool.js'

export function registerToolRoutes(ctx, { live, callLlm, liveCanvas, webServerPort, timeMachineEngine, workspaceRoot }) {
  let lastRunTimestamp = 0
  const RUN_MIN_INTERVAL_MS = 1000
  const getDeps = () => ({
    live,
    callLlm,
    liveCanvas,
    webServerPort: webServerPort || undefined,
    timeMachineEngine: timeMachineEngine || undefined,
    workspaceRoot: workspaceRoot || undefined,
    ctx,
  })

  ctx.effect(() => {
    return getWebServer(ctx)?.register({
      kind: 'exact',
      path: '/dsh-moa/tool/run',
      handler: async (req, res) => {
        if (!assertAuthorizedRequest(req, res, ctx)) return
        if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'POST required' })
        if (!isSafeWriteRequest(req)) {
          writeJson(res, 403, { ok: false, error: 'Forbidden: cross-site request rejected' })
          return
        }
        try {
          const raw = await readBody(req)
          const payload = JSON.parse(raw || '{}')
          const now = Date.now()
          if (now - lastRunTimestamp < RUN_MIN_INTERVAL_MS) {
            writeJson(res, 429, { ok: false, error: 'Rate limit exceeded: please wait before starting another run' })
            return
          }
          lastRunTimestamp = now
          const result = await invokeMoA(payload, getDeps())
          writeJson(res, 200, result)
        } catch (err) {
          const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600 ? err.status : 500
          writeJson(res, status, { ok: false, error: err?.message || String(err) })
        }
      },
    })
  }, 'dsh-moa: structured tool run route')

  ctx.effect(() => {
    return getWebServer(ctx)?.register({
      kind: 'exact',
      path: '/dsh-moa/tool/manifest',
      handler: (req, res) => {
        if (!assertAuthorizedRequest(req, res, ctx)) return
        if (req.method !== 'GET') return writeJson(res, 405, { ok: false, error: 'GET required' })
        writeJson(res, 200, {
          ok: true,
          name: MOA_TOOL_NAME,
          description: MOA_TOOL_DESCRIPTION,
          parameters: MOA_TOOL_PARAMETERS,
          output: MOA_TOOL_OUTPUT_SCHEMA,
          endpoint: '/dsh-moa/tool/run',
        })
      },
    })
  }, 'dsh-moa: structured tool manifest route')
}
