import type { Context } from 'cordis'

interface HostConfig { readonly version: string }
export const hostVersion = (ctx: Context) => (ctx.get('config') as HostConfig)?.version ?? 'unknown'

// Events have prototype methods, so preserve the prototype while changing per-connection fields.
export const cloneObj = <T>(obj: T): T => Object.assign(Object.create(Object.getPrototypeOf(obj)), obj)

// Scoped timers via ctx.effect work identically across cordis rc.11 (`timer`) and rc.15 (`std:timer`).
export function scheduleInterval(ctx: Context, callback: () => void, ms: number): () => void {
  if (typeof ctx.effect === 'function') {
    return ctx.effect(() => {
      const id = setInterval(callback, ms)
      return () => clearInterval(id)
    })
  }
  return (ctx as unknown as { interval(fn: () => void, ms: number): () => void }).interval(callback, ms)
}

export function scheduleTimeout(ctx: Context, callback: () => void, ms: number): () => void {
  if (typeof ctx.effect === 'function') {
    let dispose: (() => void) | undefined
    dispose = ctx.effect(() => {
      const id = setTimeout(() => {
        dispose?.()
        callback()
      }, ms)
      return () => clearTimeout(id)
    })
    return dispose
  }
  return (ctx as unknown as { timeout(fn: () => void, ms: number): () => void }).timeout(callback, ms)
}

const RAW_BLOB_KEYS = new Set(['base64', 'raw_pb'])
const BASE64_URI_PREFIX = 'base64://'
const DATA_URI_MARKER = ';base64,'
const DATA_URI_SCHEME = 'data:'

function isPureBase64Char(c: number): boolean {
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 43 || c === 47 || c === 61
}

function isBase64UriChar(c: number): boolean {
  return isPureBase64Char(c) || c === 95 || c === 45
}

function isMimeChar(c: number): boolean {
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57)
    || c === 95 || c === 47 || c === 46 || c === 43 || c === 45
}

// Iterative scan instead of RegExp quantifiers: V8 Irregexp overflows its call stack on ~6MB+ base64 payloads.
function redactBase64Uri(value: string): string {
  let searchFrom = 0
  let lastIndex = 0
  let out = ''
  while (searchFrom < value.length) {
    const marker = value.indexOf(BASE64_URI_PREFIX, searchFrom)
    if (marker < 0) break
    const b64Start = marker + BASE64_URI_PREFIX.length
    let b64End = b64Start
    while (b64End < value.length && isBase64UriChar(value.charCodeAt(b64End))) b64End++
    if (b64End - b64Start >= 64) {
      out += value.slice(lastIndex, marker) + `base64://<${b64End - b64Start} chars>`
      lastIndex = b64End
    }
    searchFrom = b64End
  }
  return lastIndex === 0 ? value : out + value.slice(lastIndex)
}

function redactDataUri(value: string): string {
  let searchFrom = 0
  let lastIndex = 0
  let out = ''
  while (searchFrom < value.length) {
    const marker = value.indexOf(DATA_URI_MARKER, searchFrom)
    if (marker < 0) break
    const b64Start = marker + DATA_URI_MARKER.length
    let b64End = b64Start
    while (b64End < value.length && isBase64UriChar(value.charCodeAt(b64End))) b64End++
    if (b64End - b64Start >= 64) {
      let mimeStart = marker
      while (mimeStart > lastIndex && isMimeChar(value.charCodeAt(mimeStart - 1))) mimeStart--
      if (mimeStart < marker && mimeStart >= lastIndex + DATA_URI_SCHEME.length
        && value.startsWith(DATA_URI_SCHEME, mimeStart - DATA_URI_SCHEME.length)) {
        const uriStart = mimeStart - DATA_URI_SCHEME.length
        const mime = value.slice(mimeStart, marker)
        out += value.slice(lastIndex, uriStart) + `data:${mime};base64,<${b64End - b64Start} chars>`
        lastIndex = b64End
      }
    }
    searchFrom = b64End
  }
  return lastIndex === 0 ? value : out + value.slice(lastIndex)
}

function isPureBase64(value: string): boolean {
  if (value.length < 256) return false
  for (let i = 0; i < value.length; i++) {
    if (!isPureBase64Char(value.charCodeAt(i))) return false
  }
  return true
}

function sanitizeStringForLog(value: string, key?: string): string {
  if (value.length <= 80) return value
  if (key && RAW_BLOB_KEYS.has(key)) {
    return `<${key} ${value.length} chars>`
  }
  let next = value
  if (next.includes(BASE64_URI_PREFIX)) {
    next = redactBase64Uri(next)
  }
  if (next.includes(DATA_URI_MARKER)) {
    next = redactDataUri(next)
  }
  if (next === value && isPureBase64(value)) {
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
