import { afterEach, describe, expect, it, vi } from 'vitest'
import { once } from 'node:events'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { Context, Service } from 'cordis'
import { WebSocket, WebSocketServer } from 'ws'
import Onebot11Adapter from '../../src/adapter'
import type { OB11Config } from '../../src/config'
import { ChatType, ElementType, GroupMemberRole, type OfflineMessageCreatedEvent, type RawMessage } from '@luckylillia-dev/plugin-nt-protocol/api'

const cleanups: Array<() => unknown | Promise<unknown>> = []

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn()
  }
})

async function freePort(): Promise<number> {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = (server.address() as AddressInfo).port
  await new Promise<void>(resolve => server.close(() => resolve()))
  return port
}

function makeRawPrivateMessage(opts: {
  msgId: string
  msgSeq: number
  msgRandom: number
  text: string
  senderUin?: number
  senderUid?: string
}): RawMessage {
  const senderUin = opts.senderUin ?? 20001
  const senderUid = opts.senderUid ?? 'u_alice'
  return {
    msgId: opts.msgId,
    msgTime: 1700000100,
    msgSeq: opts.msgSeq,
    msgRandom: opts.msgRandom,
    senderUid,
    senderUin,
    peerUid: 'u_alice',
    peerUin: 20001,
    sendNickName: 'Alice',
    sendMemberName: '',
    chatType: ChatType.C2C,
    elements: [{
      elementType: ElementType.Text,
      textElement: { content: opts.text, atType: 0, atUid: '', atNtUid: '' },
    }],
    peerName: 'Alice',
    tempFromGroupCode: 0,
    clientSeq: opts.msgSeq,
    forwardAvatar: '',
    memberRole: GroupMemberRole.NotApplicable,
  }
}

async function createAdapterContext(
  connect: OB11Config['connect'],
  pendingOffline: OfflineMessageCreatedEvent[] = [],
) {
  const ctx = new Context()
  const services = [
    'ntMsgApi', 'ntFileApi', 'ntFriendApi', 'ntGroupApi',
    'ntUserApi', 'ntWebApi', 'ntSystemApi', 'store',
    'app', 'qqProtocol', 'timer', 'config',
  ] as const

  for (const name of services) {
    class Stub extends Service {
      constructor(c: Context) { super(c, name) }
    }
    if (name === 'qqProtocol') {
      ;(Stub.prototype as any).selfInfo = { uin: '12345', uid: 'u_12345', nick: 'Bot', online: true }
    }
    if (name === 'app') {
      ;(Stub.prototype as any).getPendingOfflineMessages = vi.fn(() => pendingOffline)
    }
    if (name === 'store') {
      let nextId = 100
      ;(Stub.prototype as any).createMsgShortId = vi.fn(() => nextId++)
      ;(Stub.prototype as any).addFileCache = vi.fn(async () => {})
    }
    if (name === 'ntUserApi') {
      ;(Stub.prototype as any).getUserByUid = vi.fn(async () => ({ uin: 20001, uid: 'u_alice', nick: 'Alice' }))
      ;(Stub.prototype as any).getUinByUid = vi.fn(async () => 20001)
    }
    if (name === 'ntFriendApi') {
      ;(Stub.prototype as any).getFriendByUid = vi.fn(async () => ({ uin: 20001, uid: 'u_alice', nick: 'Alice', remark: '' }))
      ;(Stub.prototype as any).isFriend = vi.fn(async () => true)
    }
    if (name === 'timer') {
      ;(Stub.prototype as any).interval = (fn: () => void, ms: number) => {
        const t = setInterval(fn, ms)
        return () => clearInterval(t)
      }
      ;(Stub.prototype as any).timeout = (fn: () => void, ms: number) => {
        const t = setTimeout(fn, ms)
        return () => clearTimeout(t)
      }
    }
    if (name === 'config') {
      ;(Stub.prototype as any).version = '9.test'
      ;(Stub.prototype as any).get = () => ({})
    }
    const f = ctx.plugin(Stub)
    await f.await()
    cleanups.push(() => f.dispose())
  }
  ctx.mixin('timer', ['interval', 'timeout'])

  const adapterFiber = ctx.plugin(Onebot11Adapter, { enable: true, connect })
  await adapterFiber.await()
  cleanups.push(() => adapterFiber.dispose())
  return { ctx }
}

const baseCommon = {
  enable: true,
  token: '',
  messageFormat: 'array' as const,
  reportSelfMessage: false,
  debug: false,
}

describe('OneBot 11 offline message reporting (Issue #715)', () => {
  it('filters nt/offline-message-created per connection when mixed reportOfflineMessage switches are configured', async () => {
    const portEnabled = await freePort()
    const portDisabled = await freePort()

    const { ctx } = await createAdapterContext([
      { ...baseCommon, type: 'ws', host: '127.0.0.1', port: portEnabled, heartInterval: 60000, reportOfflineMessage: true },
      { ...baseCommon, type: 'ws', host: '127.0.0.1', port: portDisabled, heartInterval: 60000, reportOfflineMessage: false },
    ])

    const receivedEnabled: any[] = []
    const receivedDisabled: any[] = []

    const wsEnabled = new WebSocket(`ws://127.0.0.1:${portEnabled}/event`)
    const wsDisabled = new WebSocket(`ws://127.0.0.1:${portDisabled}/event`)
    cleanups.push(() => wsEnabled.terminate(), () => wsDisabled.terminate())

    wsEnabled.on('message', data => {
      const parsed = JSON.parse(data.toString())
      if (parsed.post_type === 'message') receivedEnabled.push(parsed)
    })
    wsDisabled.on('message', data => {
      const parsed = JSON.parse(data.toString())
      if (parsed.post_type === 'message') receivedDisabled.push(parsed)
    })
    await Promise.all([once(wsEnabled, 'open'), once(wsDisabled, 'open')])

    const offlineRaw = makeRawPrivateMessage({ msgId: 'off-1', msgSeq: 1, msgRandom: 101, text: 'hello offline' })
    const liveRaw = makeRawPrivateMessage({ msgId: 'live-1', msgSeq: 2, msgRandom: 102, text: 'hello live' })

    await ctx.parallel('nt/offline-message-created', { message: offlineRaw, self: false })
    await ctx.parallel('nt/message-created', { message: liveRaw })

    await vi.waitFor(() => {
      expect(receivedEnabled).toHaveLength(2)
      expect(receivedDisabled).toHaveLength(1)
    })

    expect(receivedEnabled.map(e => e.raw_message)).toEqual(['hello offline', 'hello live'])
    expect(receivedDisabled.map(e => e.raw_message)).toEqual(['hello live'])
  })

  it('buffers offline messages in forward WS until the first event client connects and flushes after CONNECT', async () => {
    const port = await freePort()
    const { ctx } = await createAdapterContext([
      { ...baseCommon, type: 'ws', host: '127.0.0.1', port, heartInterval: 60000, reportOfflineMessage: true },
    ])

    // Emit offline message before any forward WS client has connected
    const offlineRaw = makeRawPrivateMessage({ msgId: 'off-ws-1', msgSeq: 5, msgRandom: 501, text: 'buffered for ws' })
    await ctx.parallel('nt/offline-message-created', { message: offlineRaw, self: false })
    await new Promise(r => setTimeout(r, 30))

    const frames: any[] = []
    const client = new WebSocket(`ws://127.0.0.1:${port}/event`)
    cleanups.push(() => client.terminate())
    client.on('message', data => frames.push(JSON.parse(data.toString())))

    await vi.waitFor(() => expect(frames.length).toBeGreaterThanOrEqual(2))
    expect(frames[0]).toMatchObject({ post_type: 'meta_event', sub_type: 'connect' })
    expect(frames[1]).toMatchObject({ post_type: 'message', raw_message: 'buffered for ws' })
  })

  it('buffers offline messages in reverse WS before handshake completes and flushes after CONNECT on open', async () => {
    const port = await freePort()
    // Start adapter with reverse WS pointing to a server that starts slightly later (simulating async handshake/reconnect)
    const pendingMsg = makeRawPrivateMessage({ msgId: 'off-rws-1', msgSeq: 7, msgRandom: 701, text: 'buffered for reverse ws' })
    const { ctx } = await createAdapterContext([
      { ...baseCommon, type: 'ws-reverse', url: `ws://127.0.0.1:${port}/ob11`, heartInterval: 60000, reportOfflineMessage: true },
    ], [{ message: pendingMsg, self: false }])

    // Also emit the exact same message as an event to verify adapter-side dedup against replay
    await ctx.parallel('nt/offline-message-created', { message: pendingMsg, self: false })

    // Now start the reverse WS server; adapter's reconnect/handshake will connect and flush
    const frames: any[] = []
    const wss = new WebSocketServer({ host: '127.0.0.1', port })
    cleanups.push(() => {
      for (const c of wss.clients) c.terminate()
      return new Promise<void>(resolve => wss.close(() => resolve()))
    })
    wss.on('connection', (socket) => {
      socket.on('message', data => frames.push(JSON.parse(data.toString())))
    })

    await vi.waitFor(() => expect(frames.length).toBeGreaterThanOrEqual(2), { timeout: 6000 })
    expect(frames[0]).toMatchObject({ post_type: 'meta_event', sub_type: 'connect' })
    const msgFrames = frames.filter(f => f.post_type === 'message')
    expect(msgFrames).toHaveLength(1)
    expect(msgFrames[0]).toMatchObject({ post_type: 'message', raw_message: 'buffered for reverse ws' })
  })

  it('buffers offline messages in HTTP SSE until the first SSE subscriber connects', async () => {
    const port = await freePort()
    const { ctx } = await createAdapterContext([
      { ...baseCommon, type: 'http', host: '127.0.0.1', port, reportOfflineMessage: true },
    ])

    const offlineRaw = makeRawPrivateMessage({ msgId: 'off-sse-1', msgSeq: 9, msgRandom: 901, text: 'buffered for sse' })
    await ctx.parallel('nt/offline-message-created', { message: offlineRaw, self: false })
    await new Promise(r => setTimeout(r, 30))

    const controller = new AbortController()
    cleanups.push(() => controller.abort())
    const res = await fetch(`http://127.0.0.1:${port}/_events`, { signal: controller.signal })
    expect(res.ok).toBe(true)

    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let accumulated = ''
    while (!accumulated.includes('buffered for sse')) {
      const { value, done } = await reader.read()
      if (done) break
      accumulated += decoder.decode(value, { stream: true })
    }
    expect(accumulated).toContain('buffered for sse')
    controller.abort()
  })
})
