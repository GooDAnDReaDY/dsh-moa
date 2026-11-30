// `Config` keeps volatile fields in reactive boxes (e.g. `presets`), and the
// plugin unwraps them through `plainConfig` before use. Tests that inspect the
// schema need the same view, otherwise arrays look like `{ get() }` (#393).
import { Config } from '../../lib/moa-schema.js'

export function unwrapVolatile(value, depth = 0) {
  if (depth > 8) return value
  if (value && typeof value.get === 'function') return unwrapVolatile(value.get(), depth + 1)
  if (Array.isArray(value)) return value.map((item) => unwrapVolatile(item, depth + 1))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[key] = unwrapVolatile(item, depth + 1)
    return out
  }
  return value
}

export function configDefaults(raw = {}) {
  return unwrapVolatile(Config(raw))
}
