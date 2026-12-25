/**
 * DeepSeek Harness Mixture of Agents (MoA) — HTTP Route Dispatcher
 * Subroutes are modularized in lib/routes/ for line budget compliance.
 */

import { registerPresetRoutes } from './routes/presets.js'
import { registerHistoryRoutes } from './routes/history.js'
import { registerWorkbenchRoutes } from './routes/workbench.js'
import { registerPipelineRoutes } from './routes/pipeline.js'
import { registerCacheRoutes } from './routes/cache.js'
import { registerPreferencesRoutes } from './routes/preferences.js'
import { registerBenchmarkRoutes } from './routes/benchmark.js'
import { registerStreamRoutes } from './routes/stream.js'
import { registerHeatmapRoutes } from './routes/heatmap.js'
import { registerBattleRoutes } from './routes/battle.js'
import { registerMixerRoutes } from './routes/mixer.js'
import { registerTimelineRoutes } from './routes/timeline.js'
import { registerOutcomeRoutes } from './routes/outcomes.js'
import { registerToolRoutes } from './routes/tool.js'

export { registerPresetRoutes } from './routes/presets.js'
export { registerHistoryRoutes } from './routes/history.js'
export { registerWorkbenchRoutes } from './routes/workbench.js'
export { registerPipelineRoutes } from './routes/pipeline.js'
export { registerCacheRoutes } from './routes/cache.js'
export { registerPreferencesRoutes } from './routes/preferences.js'
export { registerBenchmarkRoutes } from './routes/benchmark.js'
export { registerStreamRoutes } from './routes/stream.js'
export { registerHeatmapRoutes } from './routes/heatmap.js'
export { registerBattleRoutes } from './routes/battle.js'
export { registerMixerRoutes } from './routes/mixer.js'
export { registerTimelineRoutes } from './routes/timeline.js'
export { registerOutcomeRoutes } from './routes/outcomes.js'
export { registerToolRoutes } from './routes/tool.js'

export function registerMoaRoutes(ctx, deps) {
  registerPresetRoutes(ctx, deps)
  registerHistoryRoutes(ctx, deps)
  registerWorkbenchRoutes(ctx, deps)
  registerPipelineRoutes(ctx, deps)
  registerCacheRoutes(ctx, deps)
  registerPreferencesRoutes(ctx, deps)
  registerBenchmarkRoutes(ctx, deps)
  registerStreamRoutes(ctx, deps)
  registerHeatmapRoutes(ctx, deps)
  registerBattleRoutes(ctx, deps)
  registerMixerRoutes(ctx, deps)
  registerTimelineRoutes(ctx, deps)
  registerOutcomeRoutes(ctx, deps)
  registerToolRoutes(ctx, deps)
}
