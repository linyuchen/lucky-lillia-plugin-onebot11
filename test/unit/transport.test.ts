import { afterEach, describe, expect, it, vi } from 'vitest'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { WebSocket } from 'ws'
import { BaseAction, ActionName, OB11Response } from '../../src/protocol'
import type { Context } from 'cordis'
import { OB11Http } from '../../src/connect/http'
import { OB11WebSocket } from '../../src/connect/ws'
import { initActionMap } from '../../src/action'
import { OB11Schema, validateListeners } from '../../src/settings'
import { sanitizeForLog } from '../../src/support'

const stops: (() => Promise<unknown>)[] = []
afterEach(async () => { for (const stop of stops.splice(0).reverse()) await stop() })

const logger = { info: vi.fn(), error: vi.fn(), warn: vi.fn() }
function accountContext() {
  return { logger, qqProtocol: { selfInfo: { uin: '12345', online: true } },
    interval: () => () => {}, setTimeout: () => () => {},
    get: () => ({ version: '9.test' }),
  } as unknown as Context
}

class Login extends BaseAction<{}, { user_id: number }> {
  actionName = ActionName.GetLoginInfo
  async _handle() { return { user_id: 12345 } }
}

function connections(ctx: Context) {
  const login = new Login({ ctx })
  const actions = initActionMap({ ctx })
  actions.set('get_login_info', login)
  return actions
}
const common = { enable: true, host: '127.0.0.1', port: 0, token: 'test-token',
  reportSelfMessage: false, reportOfflineMessage: false, debug: false, messageFormat: 'array' as const }

describe('standalone OneBot transport', () => {
  it('serves HTTP actions with authentication, JSON errors and port release', async () => {
    const ctx = accountContext()
    const http = new OB11Http(ctx, { ...common, type: 'http', actionMap: connections(ctx) })
    stops.push(() => http.stop())
    http.start()
    const server = (http as any).server
    if (!server.listening) await once(server, 'listening')
    const port = (server.address() as AddressInfo).port
    const base = `http://127.0.0.1:${port}`
    const unauthorized = await fetch(`${base}/get_login_info`)
    expect(unauthorized.status).toBe(403)
    const headers = { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' }
    const result = await fetch(`${base}/get_login_info`, { method: 'POST', headers, body: '{}' })
    expect(await result.json()).toMatchObject({ status: 'ok', retcode: 0, data: { user_id: 12345 } })
    const bad = await fetch(`${base}/get_login_info`, { method: 'POST', headers, body: '{' })
    expect(await bad.json()).toMatchObject({ status: 'failed', retcode: 400 })
    const missing = await fetch(`${base}/not_an_action`, { headers })
    expect(missing.status).toBe(404)
    await http.stop()
    // Reusing the same listening port catches leaked servers after plugin reload.
    const next = new OB11Http(ctx, { ...common, port, type: 'http', actionMap: connections(ctx) })
    stops.push(() => next.stop())
    next.start()
    if (!(next as any).server.listening) await once((next as any).server, 'listening')
  })

  it('replies over WebSocket with echo and closes the listener on stop', async () => {
    const ctx = accountContext()
    const transport = new OB11WebSocket(ctx, { ...common, type: 'ws', heartInterval: 60000, actionMap: connections(ctx) })
    stops.push(() => transport.stop())
    transport.start()
    const server = (transport as any).wsServer
    if (!server.address()) await once(server, 'listening')
    const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/api`
    const socket = new WebSocket(url, { headers: { Authorization: 'Bearer test-token' } })
    stops.push(async () => { socket.terminate() })
    await once(socket, 'open')
    const reply = once(socket, 'message')
    socket.send(JSON.stringify({ action: 'get_login_info', params: {}, echo: 'echo-1' }))
    expect(JSON.parse((await reply)[0].toString())).toEqual(OB11Response.ok({ user_id: 12345 }, 'echo-1'))
    const closed = once(socket, 'close')
    await transport.stop()
    await closed
  })

  it('owns independent action instances without an ntOnebot account service', () => {
    const ctx = accountContext()
    const actions = initActionMap({ ctx })
    expect(actions.get('get_login_info')).toBeDefined()
    expect(actions.get('get_login_info')).not.toBe(initActionMap({ ctx }).get('get_login_info'))
    expect(actions.has('get_event')).toBe(true)
    expect(actions.has('.handle_quick_operation')).toBe(true)
    expect('ntOnebot' in ctx).toBe(false)
    expect(actions.get('get_event_async')).toBe(actions.get('get_event'))
  })
})

describe('OneBot settings', () => {
  it('preserves existing connection fields and supports all four transports', () => {
    const parsed = OB11Schema({ connect: [
      { type: 'http', name: null, filter: null, customField: 'preserved' },
      { type: 'ws' }, { type: 'ws-reverse', url: 'ws://127.0.0.1:9000' },
      { type: 'http-post', url: 'http://127.0.0.1:9000' },
    ] })
    expect(parsed.connect).toHaveLength(4)
    expect(parsed.connect[0]).toMatchObject({ host: '127.0.0.1', port: 3000, customField: 'preserved' })
    expect(() => validateListeners(parsed)).not.toThrow()
  })
  it.each(['', '0.0.0.0', '::'])('requires a token only for enabled public listeners on %s', host => {
    const config = OB11Schema({ connect: [{ type: 'http', enable: true, host }] })
    expect(() => validateListeners(config)).toThrow('Token')
    config.connect[0].enable = false
    expect(() => validateListeners(config)).not.toThrow()
    config.connect[0].enable = true
    config.connect[0].token = 'token'
    expect(() => validateListeners(config)).not.toThrow()
  })
  it('requires a valid ws:// or wss:// url only for enabled reverse WebSocket adapters', () => {
    for (const badUrl of ['', '   ', '127.0.0.1:8080', 'http://127.0.0.1:8080']) {
      const config = OB11Schema({ connect: [{ type: 'ws-reverse', enable: true, url: badUrl }] })
      expect(() => validateListeners(config)).toThrow('连接地址')
      config.connect[0].enable = false
      expect(() => validateListeners(config)).not.toThrow()
    }
    for (const goodUrl of ['ws://127.0.0.1:8080', 'wss://example.com/onebot', '  ws://127.0.0.1:8080  ']) {
      const config = OB11Schema({ connect: [{ type: 'ws-reverse', enable: true, url: goodUrl }] })
      expect(() => validateListeners(config)).not.toThrow()
    }
  })
})

describe('base64 log sanitization', () => {
  it('redacts base64://, data: URI, CQ code base64, and raw base64 fields without mutating originals', () => {
    const plain = { action: 'send_group_msg', params: { group_id: 123, message: '你好，这是一段普通的长文本消息。'.repeat(25) } }
    expect(sanitizeForLog(plain)).toBe(plain)

    const b64 = 'iVBORw0KGgoAAAANSUhEUgAA'.repeat(20)
    const original = {
      action: 'send_group_msg',
      params: {
        group_id: 123456,
        message: [
          { type: 'image', data: { file: `base64://${b64}` } },
          { type: 'image', data: { file: `data:image/png;base64,${b64}` } },
        ],
        cq: `前文 [CQ:image,file=base64://${b64},subType=0] 后文`,
        base64: b64,
      },
    }
    const logged = sanitizeForLog(original)
    expect(logged).toEqual({
      action: 'send_group_msg',
      params: {
        group_id: 123456,
        message: [
          { type: 'image', data: { file: `base64://<${b64.length} chars>` } },
          { type: 'image', data: { file: `data:image/png;base64,<${b64.length} chars>` } },
        ],
        cq: `前文 [CQ:image,file=base64://<${b64.length} chars>,subType=0] 后文`,
        base64: `<base64 ${b64.length} chars>`,
      },
    })
    // Original payload passed to action handlers must remain untouched
    expect(original.params.message[0].data.file).toBe(`base64://${b64}`)
  })

  it('logs sanitized base64 over WebSocket and HTTP while delivering the full payload to actions', async () => {
    logger.info.mockClear()
    const ctx = accountContext()
    let receivedFile = ''
    class EchoImage extends BaseAction<{ file: string }, { len: number }> {
      actionName = 'test_send_img' as ActionName
      async _handle(payload: { file: string }) {
        receivedFile = payload.file
        return { len: payload.file.length }
      }
    }
    const actions = connections(ctx)
    actions.set('test_send_img', new EchoImage({ ctx }))

    const http = new OB11Http(ctx, { ...common, type: 'http', actionMap: actions })
    stops.push(() => http.stop())
    await http.start()
    const port = ((http as any).server.address() as AddressInfo).port

    const bigFile = `base64://${'A'.repeat(5000)}`
    const res = await fetch(`http://127.0.0.1:${port}/test_send_img`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ file: bigFile }),
    })
    expect(await res.json()).toMatchObject({ status: 'ok', data: { len: bigFile.length } })
    expect(receivedFile).toBe(bigFile)
    const httpLogCall = logger.info.mock.calls.find(call => call[0] === '收到 HTTP 请求')
    expect(httpLogCall?.[2]).toEqual({ file: 'base64://<5000 chars>' })
  })

  it('handles multi-megabyte base64 payloads without overflowing the V8 RegExp stack', async () => {
    logger.info.mockClear()
    const huge = 'A'.repeat(10 * 1024 * 1024)
    expect(sanitizeForLog({
      uri: `base64://${huge}`,
      dataUri: `data:image/png;base64,${huge}`,
      cq: `[CQ:image,file=base64://${huge},subType=0]`,
      pure: huge,
    })).toEqual({
      uri: `base64://<${huge.length} chars>`,
      dataUri: `data:image/png;base64,<${huge.length} chars>`,
      cq: `[CQ:image,file=base64://<${huge.length} chars>,subType=0]`,
      pure: `<base64 ${huge.length} chars>`,
    })

    const ctx = accountContext()
    let receivedLen = 0
    class EchoImage extends BaseAction<{ file: string }, { len: number }> {
      actionName = 'test_huge_img' as ActionName
      async _handle(payload: { file: string }) {
        receivedLen = payload.file.length
        return { len: payload.file.length }
      }
    }
    const actions = connections(ctx)
    actions.set('test_huge_img', new EchoImage({ ctx }))

    const ws = new OB11WebSocket(ctx, { ...common, type: 'ws', actionMap: actions })
    stops.push(() => ws.stop())
    await ws.start()
    const port = ((ws as any).wsServer.address() as AddressInfo).port

    const client = new WebSocket(`ws://127.0.0.1:${port}`, { headers: { Authorization: 'Bearer test-token' } })
    stops.push(() => new Promise(resolve => {
      if (client.readyState === WebSocket.CLOSED) return resolve()
      client.once('close', () => resolve())
      client.close()
    }))
    await new Promise<void>((resolve, reject) => {
      client.once('open', () => resolve())
      client.once('error', reject)
    })

    const bigFile = `base64://${huge}`
    const reply = new Promise<any>((resolve) => {
      client.on('message', (raw) => {
        const parsed = JSON.parse(raw.toString())
        if (parsed.echo === 'huge-1') resolve(parsed)
      })
    })
    client.send(JSON.stringify({ action: 'test_huge_img', params: { file: bigFile }, echo: 'huge-1' }))
    const res = await reply
    expect(res).toMatchObject({ status: 'ok', retcode: 0, echo: 'huge-1', data: { len: bigFile.length } })
    expect(receivedLen).toBe(bigFile.length)
  })
})
