import { describe, expect, it, vi } from 'vitest'
import { Context } from 'cordis'
import { ChatType } from '@luckylillia-dev/plugin-nt-protocol/api'
import { transformOutgoingSegments } from '../../src/protocol/transform/message/outgoing'
import { OB11MessageDataType } from '../../src/protocol/types'

function createCtx(opts: {
  musicCardSignUrl?: string
  signCard?: ReturnType<typeof vi.fn>
}) {
  const ctx = new Context()
  const warn = vi.fn()
  ctx.provide('config' as never, {
    get: () => ({ musicCardSignUrl: opts.musicCardSignUrl ?? '' }),
  } as never)
  ctx.provide('ntMsgApi' as never, {
    signCard: opts.signCard,
  } as never)
  ;(ctx as any).logger = { warn, info: vi.fn(), error: vi.fn(), debug: vi.fn() }
  return { ctx, warn }
}

const CUSTOM_MUSIC_SEGMENT = {
  type: OB11MessageDataType.Music as const,
  data: {
    type: 'custom' as const,
    url: 'https://music.163.com/#/song?id=33894312',
    audio: 'https://music.163.com/song/media/outer/url?id=33894312.mp3',
    title: '情非得已',
    content: '群星',
    image: 'https://example.com/cover.jpg',
  },
}

const PEER = { chatType: ChatType.Group, peerUid: '346727313' }

describe('OneBot 11 music card signing priority (self-sign first, external fallback)', () => {
  it('prefers built-in ntMsgApi.signCard even when musicCardSignUrl is configured', async () => {
    const selfSigned = JSON.stringify({
      app: 'com.tencent.music.lua',
      config: { token: '11111111111111111111111111111111' },
      meta: { music: { title: '情非得已' } },
    })
    const signCard = vi.fn(async () => selfSigned)
    const { ctx } = createCtx({
      musicCardSignUrl: 'https://example.com/external-sign',
      signCard,
    })

    const originalFetch = globalThis.fetch
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as typeof fetch
    try {
      const { sendElements } = await transformOutgoingSegments(ctx, [CUSTOM_MUSIC_SEGMENT], PEER, false)
      expect(signCard).toHaveBeenCalledTimes(1)
      expect(fetchMock).not.toHaveBeenCalled()
      expect(sendElements).toHaveLength(1)
      expect((sendElements[0] as any).arkElement.bytesData).toBe(selfSigned)
    } finally {
      globalThis.fetch = originalFetch
      await ctx.fiber.dispose()
    }
  })

  it('falls back to external musicCardSignUrl when built-in self-signing fails', async () => {
    const externalSigned = JSON.stringify({
      app: 'com.tencent.music.lua',
      config: { token: '22222222222222222222222222222222' },
      meta: { music: { title: '情非得已' } },
    })
    const signCard = vi.fn(async () => {
      throw new Error('0xb77_9 错误码 319')
    })
    const { ctx, warn } = createCtx({
      musicCardSignUrl: 'https://example.com/external-sign',
      signCard,
    })

    const originalFetch = globalThis.fetch
    const fetchMock = vi.fn(async () => new Response(externalSigned, { status: 200 }))
    globalThis.fetch = fetchMock as typeof fetch
    try {
      const { sendElements } = await transformOutgoingSegments(ctx, [CUSTOM_MUSIC_SEGMENT], PEER, false)
      expect(signCard).toHaveBeenCalledTimes(1)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledTimes(1)
      expect((sendElements[0] as any).arkElement.bytesData).toBe(externalSigned)
    } finally {
      globalThis.fetch = originalFetch
      await ctx.fiber.dispose()
    }
  })
})
