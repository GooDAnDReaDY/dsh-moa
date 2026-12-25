/**
 * DeepSeek Harness Mixture of Agents (MoA) — Callable Agent Tool (moa_run)
 *
 * Registers a typed Cordis tool for model/agent callers when dsh-tools is
 * mounted. The tool uses the same fail-closed workspace/budget contract as
 * the headless endpoint (lib/moa-invoke.js).
 */

import { service } from './services.js'
import { logger } from './logger.js'
import { bestEffort } from './best-effort.js'
import { invokeMoA } from './moa-invoke.js'

export const MOA_TOOL_NAME = 'moa_run'
export const MOA_TOOL_DESCRIPTION = 'Run DeepSeek MoA consensus or closed-loop test/CI repair (--fix) in an allowed workspace and return structured JSON: answer, winner, promoted files, diff, Test Gate outcomes, cost and runId.'
export const MOA_TOOL_PARAMETERS = {
  prompt: {
    type: 'string',
    required: true,
    description: 'Task for consensus mode, or failing test/CI log/instructions for repair mode.',
  },
  preset: {
    type: 'string',
    description: 'Configured preset name or id; defaults to the plugin default. Use "auto" for outcome-aware complexity routing.',
  },
  cwd: {
    type: 'string',
    description: 'Workspace path inside the plugin allowed workspace boundary; defaults to the host workspace.',
  },
  fix: {
    type: 'boolean',
    description: 'Run closed-loop repair (bounded attempts, Test Gate, checkpoint, rollback) instead of consensus.',
  },
  failureOutput: {
    type: 'string',
    description: 'Optional failing test/CI/lint output for repair mode.',
  },
  maxFixAttempts: {
    type: 'integer',
    description: 'Optional repair attempts (1-4; capped by preset.fix_max_attempts).',
  },
  apply: {
    type: 'boolean',
    description: 'Apply generated candidate files to the workspace (default true). False keeps deferred candidate workspaces for later promotion.',
  },
}

export const MOA_TOOL_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ok: { type: 'boolean' },
    mode: { type: 'string' },
    runId: { type: 'string' },
    preset: { type: 'string' },
    answer: { type: 'string' },
    winnerIndex: { type: 'integer' },
    winnerModel: { type: 'string' },
    promotedFiles: { type: 'array', items: { type: 'string' } },
    applied: { type: 'boolean' },
    deferredPromotion: { type: 'boolean' },
    diff: { type: 'string' },
    testGate: { type: 'json' },
    fixReport: { type: 'json' },
    autoRoute: { type: 'json' },
    costUsd: { type: 'number' },
    tokens: { type: 'integer' },
    durationMs: { type: 'number' },
    checkpoint: { type: 'json' },
    error: { type: 'json' },
  },
}

/**
 * Builds the registry-ready definition. dsh-tools is loaded lazily so hosts
 * and tests without the tools service never load its schema/LLM imports.
 */
export async function createMoaToolDefinition(deps = {}) {
  const { defineTool } = await import('@deepseek-ai/dsh-tools')
  return defineTool({
    name: MOA_TOOL_NAME,
    description: MOA_TOOL_DESCRIPTION,
    parameters: MOA_TOOL_PARAMETERS,
    output: {
      schema: MOA_TOOL_OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    timeoutMs: 600000,
    isConcurrencySafe: (args) => args.apply === false,
    async execute(args, exec) {
      return await invokeMoA({
        ...args,
        signal: exec?.signal,
      }, deps)
    },
  })
}

/**
 * Registers `moa_run` when the optional tools service is available. Headless
 * profiles without dsh-tools keep working without throwing.
 */
export function registerMoaTool(ctx, deps = {}) {
  const attach = (toolCtx) => {
    const tools = service(toolCtx, 'tools')
    if (!tools || typeof tools.register !== 'function') return null
    const ready = createMoaToolDefinition({ ...deps, ctx: deps.ctx || toolCtx })
      .then((definition) => {
        const unregister = tools.register(definition)
        const eff = typeof toolCtx.effect === 'function'
          ? toolCtx.effect
          : (typeof ctx.effect === 'function' ? ctx.effect : (fn) => fn())
        eff(() => () => {
          bestEffort('moa tool unregister', () => {
            if (typeof unregister === 'function') unregister()
          })
        }, 'dsh-moa: tool registration')
        return definition
      })
      .catch((err) => {
        logger.warn('[dsh-moa:tool] Failed to register moa_run tool:', err?.message || err)
        return null
      })
    return ready
  }

  if (service(ctx, 'tools')?.register) {
    return attach(ctx)
  }
  if (typeof ctx.inject === 'function') {
    ctx.inject(['tools'], attach)
  }
  return null
}
