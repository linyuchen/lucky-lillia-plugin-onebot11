import type { Context } from 'cordis'

interface HostConfig { readonly version: string }
export const hostVersion = (ctx: Context) => (ctx.get('config') as HostConfig)?.version ?? 'unknown'

// Events have prototype methods, so preserve the prototype while changing per-connection fields.
export const cloneObj = <T>(obj: T): T => Object.assign(Object.create(Object.getPrototypeOf(obj)), obj)

const INLINE_BASE64_URI = /base64:\/\/([A-Za-z0-9+/=_-]{64,})/g
const INLINE_DATA_URI = /data:([\w/.+-]+);base64,([A-Za-z0-9+/=_-]{64,})/g
const PURE_BASE64 = /^[A-Za-z0-9+/=]{256,}$/
const RAW_BLOB_KEYS = new Set(['base64', 'raw_pb'])

function sanitizeStringForLog(value: string, key?: string): string {
  if (value.length <= 80) return value
  if (key && RAW_BLOB_KEYS.has(key)) {
    return `<${key} ${value.length} chars>`
  }
  let next = value
  if (next.includes('base64://')) {
    next = next.replace(INLINE_BASE64_URI, (_, b64: string) => `base64://<${b64.length} chars>`)
  }
  if (next.includes(';base64,')) {
    next = next.replace(INLINE_DATA_URI, (_, mime: string, b64: string) => `data:${mime};base64,<${b64.length} chars>`)
  }
  if (next === value && value.length >= 256 && PURE_BASE64.test(value)) {
    return `<base64 ${value.length} chars>`
  }
  return next
}

export function sanitizeForLog<T>(value: T, seen?: WeakSet<object>, key?: string): T {
  if (typeof value === 'string') {
    return sanitizeStringForLog(value, key) as T
  }
  if (!value || typeof value !== 'object') {
    return value
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return `<binary ${value.byteLength} bytes>` as T
  }
  const visited = seen ?? new WeakSet<object>()
  if (visited.has(value)) return value
  visited.add(value)

  if (Array.isArray(value)) {
    let changed = false
    const copy = new Array(value.length)
    for (let i = 0; i < value.length; i++) {
      const item = value[i]
      const sanitized = sanitizeForLog(item, visited)
      copy[i] = sanitized
      if (sanitized !== item) changed = true
    }
    return (changed ? copy : value) as T
  }

  let changed = false
  const copy: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value)) {
    const sanitized = sanitizeForLog(v, visited, k)
    copy[k] = sanitized
    if (sanitized !== v) changed = true
  }
  return (changed ? copy : value) as T
}
