import { describe, expect, it, vi } from 'vitest'
import type { Context } from 'cordis'
import {
  ChatType,
  ElementType,
  type Peer,
  type RawMessage,
  type SendArkElement,
  type SendMultiForwardMsgElement,
} from '@luckylillia-dev/plugin-nt-protocol/api'
import { initActionMap } from '../../src/action'
import { OB11MessageDataType, transformOutgoingSegments } from '../../src/protocol'

const groupPeer: Peer = { chatType: ChatType.Group, peerUid: '284840486' }

function createMockCtx(overrides?: Partial<{ getForwardedMsgs: ReturnType<typeof vi.fn> }>) {
  const sentElements: unknown[][] = []
  const sendMessage = vi.fn(async (_ctx: Context, peer: Peer, elements: unknown[]) => {
    sentElements.push(elements)
    return {
      chatType: peer.chatType,
      peerUid: peer.peerUid,
      msgSeq: 1,
      elements: [{ elementType: ElementType.MultiForward, multiForwardMsgElement: { resId: 'res-id-1' } }],
    } as unknown as RawMessage
  })
  const ctx = {
    app: { sendMessage },
    store: {
      createMsgShortId: () => 101,
      getMsgInfoByShortId: vi.fn(),
      getMsgByMsgId: vi.fn(),
    },
    qqProtocol: { selfInfo: { uin: '54321', nick: 'bot', uid: 'u_54321' } },
    ntUserApi: { getUidByUin: vi.fn(async (uin: number) => `u_${uin}`) },
    ntFriendApi: { isFriend: vi.fn(async () => true) },
    ntMsgApi: {
      getForwardedMsgs: overrides?.getForwardedMsgs ?? vi.fn(async () => ({ msgList: [] })),
    },
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
  } as unknown as Context
  return { ctx, sendMessage, sentElements }
}

describe('forward message custom display options', () => {
  it.each([
    ['send_forward_msg', { group_id: 284840486 }],
    ['send_group_forward_msg', { group_id: 284840486 }],
    ['send_private_forward_msg', { user_id: 123456 }],
  ])('%s passes source, news, summary and prompt to SendElement.forward', async (actionName, target) => {
    const { ctx, sentElements } = createMockCtx()
    const news = [{ text: '第一行预览' }, { text: '第二行预览' }]
    const result = await initActionMap({ ctx }).get(actionName)!.handle({
      ...target,
      messages: [
        {
          type: OB11MessageDataType.Node,
          data: {
            user_id: 10001,
            nickname: 'Alice',
            content: [{ type: OB11MessageDataType.Text, data: { text: 'hello' } }],
          },
        },
      ],
      source: '自定义标题',
      news,
      summary: '自定义摘要',
      prompt: '[自定义外显]',
    }, { messageFormat: 'array', debug: false })

    expect(result.status).toBe('ok')
    const forward = sentElements[0][0] as SendMultiForwardMsgElement
    expect(forward.elementType).toBe(ElementType.MultiForward)
    expect(forward.multiForwardMsgElement.title).toBe('自定义标题')
    expect(forward.multiForwardMsgElement.preview).toEqual(['第一行预览', '第二行预览'])
    expect(forward.multiForwardMsgElement.summary).toBe('自定义摘要')
    expect(forward.multiForwardMsgElement.prompt).toBe('[自定义外显]')
  })

  it('leaves preview undefined when news is empty or omitted', async () => {
    const { ctx, sentElements } = createMockCtx()
    const actions = initActionMap({ ctx })

    await actions.get('send_group_forward_msg')!.handle({
      group_id: 284840486,
      messages: [
        {
          type: OB11MessageDataType.Node,
          data: {
            user_id: 10001,
            nickname: 'Alice',
            content: 'hello',
          },
        },
      ],
      news: [],
    }, { messageFormat: 'array', debug: false })

    await actions.get('send_group_forward_msg')!.handle({
      group_id: 284840486,
      messages: [
        {
          type: OB11MessageDataType.Node,
          data: {
            user_id: 10001,
            nickname: 'Alice',
            content: 'hello',
          },
        },
      ],
    }, { messageFormat: 'array', debug: false })

    expect((sentElements[0][0] as SendMultiForwardMsgElement).multiForwardMsgElement.preview).toBeUndefined()
    expect((sentElements[1][0] as SendMultiForwardMsgElement).multiForwardMsgElement.preview).toBeUndefined()
  })

  it('forwards custom display options on nested node elements', async () => {
    const { ctx } = createMockCtx()
    const { sendElements } = await transformOutgoingSegments(ctx, [
      {
        type: OB11MessageDataType.Node,
        data: {
          uin: 10001,
          name: 'Outer',
          source: '内层标题',
          news: [{ text: '内层预览' }],
          summary: '内层摘要',
          prompt: '[内层外显]',
          content: [
            {
              type: OB11MessageDataType.Node,
              data: {
                uin: 10002,
                name: 'Inner',
                content: [{ type: OB11MessageDataType.Text, data: { text: 'inside' } }],
              },
            },
          ],
        },
      },
    ], groupPeer, true)

    const outer = sendElements[0] as SendMultiForwardMsgElement
    const inner = outer.multiForwardMsgElement.nodes![0].elements[0] as SendMultiForwardMsgElement
    expect(inner.elementType).toBe(ElementType.MultiForward)
    expect(inner.multiForwardMsgElement.title).toBe('内层标题')
    expect(inner.multiForwardMsgElement.preview).toEqual(['内层预览'])
    expect(inner.multiForwardMsgElement.summary).toBe('内层摘要')
    expect(inner.multiForwardMsgElement.prompt).toBe('[内层外显]')
  })

  it('applies custom display options and keeps defaults for forward segment with id', async () => {
    const getForwardedMsgs = vi.fn(async () => ({
      msgList: [
        {
          chatType: ChatType.Group,
          sendNickName: 'Alice',
          elements: [{ elementType: ElementType.Text, textElement: { content: 'hi' } }],
        },
      ],
    }))
    const { ctx } = createMockCtx({ getForwardedMsgs })

    const custom = await transformOutgoingSegments(ctx, [
      {
        type: OB11MessageDataType.Forward,
        data: {
          id: 'res-123',
          source: '卡片标题',
          news: [{ text: '自定义行' }],
          summary: '卡片摘要',
          prompt: '[卡片外显]',
        },
      },
    ], groupPeer, false)

    const customArk = JSON.parse((custom.sendElements[0] as SendArkElement).arkElement.bytesData!)
    expect(customArk.desc).toBe('[卡片外显]')
    expect(customArk.prompt).toBe('[卡片外显]')
    expect(customArk.meta.detail.source).toBe('卡片标题')
    expect(customArk.meta.detail.news).toEqual([{ text: '自定义行' }])
    expect(customArk.meta.detail.summary).toBe('卡片摘要')

    const fallback = await transformOutgoingSegments(ctx, [
      {
        type: OB11MessageDataType.Forward,
        data: { id: 'res-123' },
      },
    ], groupPeer, false)

    const fallbackArk = JSON.parse((fallback.sendElements[0] as SendArkElement).arkElement.bytesData!)
    expect(fallbackArk.desc).toBe('[聊天记录]')
    expect(fallbackArk.prompt).toBe('[聊天记录]')
    expect(fallbackArk.meta.detail.source).toBe('群聊的聊天记录')
    expect(fallbackArk.meta.detail.news).toEqual([{ text: 'Alice: hi' }])
    expect(fallbackArk.meta.detail.summary).toBe('查看1条转发消息')
  })

  it('supports forward segment with content nodes and custom display options', async () => {
    const { ctx } = createMockCtx()
    const { sendElements } = await transformOutgoingSegments(ctx, [
      {
        type: OB11MessageDataType.Forward,
        data: {
          id: '',
          source: '嵌套标题',
          news: [{ text: '嵌套预览' }],
          summary: '嵌套摘要',
          prompt: '[嵌套外显]',
          content: [
            {
              type: OB11MessageDataType.Node,
              data: {
                uin: 10002,
                name: 'Bob',
                content: [{ type: OB11MessageDataType.Text, data: { text: 'nested' } }],
              },
            },
          ] as unknown as never,
        },
      },
    ], groupPeer, false)

    const forward = sendElements[0] as SendMultiForwardMsgElement
    expect(forward.elementType).toBe(ElementType.MultiForward)
    expect(forward.multiForwardMsgElement.title).toBe('嵌套标题')
    expect(forward.multiForwardMsgElement.preview).toEqual(['嵌套预览'])
    expect(forward.multiForwardMsgElement.summary).toBe('嵌套摘要')
    expect(forward.multiForwardMsgElement.prompt).toBe('[嵌套外显]')
  })
})
