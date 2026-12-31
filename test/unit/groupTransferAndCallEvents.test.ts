import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from 'cordis'
import Onebot11Adapter from '../../src/adapter'
import { OB11GroupCallEvent, OB11GroupTransferEvent, type OB11BaseEvent } from '../../src/api'
import { matchEventFilter } from '../../src/eventfilter'

const cleanups: (() => unknown | Promise<unknown>)[] = []
afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) await fn()
})

async function createAdapterHarness() {
  const root = new Context()
  const services: Record<string, unknown> = {
    ntMsgApi: {},
    ntFileApi: {},
    ntFriendApi: {},
    ntGroupApi: {},
    ntUserApi: {},
    ntWebApi: {},
    ntSystemApi: {},
    store: {},
    app: { getPendingOfflineMessages: () => [] },
    qqProtocol: { selfInfo: { uin: '12345', uid: 'u_self', nick: 'bot', online: true } },
    config: { version: '9.test' },
  }
  for (const [name, value] of Object.entries(services)) {
    root.provide(name, value)
  }

  const fiber = root.plugin(Onebot11Adapter, { enable: true, connect: [] })
  cleanups.push(async () => { await root.fiber.dispose() })
  await fiber.await()

  const dispatched: OB11BaseEvent[] = []
  const onebot = root.get('onebot') as Onebot11Adapter
  const disposeTransform = onebot.registerEventTransform((event) => {
    dispatched.push(event)
    return event
  })
  cleanups.push(disposeTransform)

  return { root, dispatched }
}

describe('OB11GroupTransferEvent (#803)', () => {
  it('constructs expected fields and matches event filters', () => {
    const event = new OB11GroupTransferEvent(595858270, 20002, 10001)
    expect(event.post_type).toBe('notice')
    expect(event.notice_type).toBe('group_transfer')
    expect(event.group_id).toBe(595858270)
    expect(event.user_id).toBe(20002)
    expect(event.operator_id).toBe(10001)
    expect(event.getSummaryEventName()).toBe('notice.group_transfer')

    expect(matchEventFilter({ post_type: 'notice', notice_type: 'group_transfer' }, event)).toBe(true)
    expect(matchEventFilter({ notice_type: 'group_transfer', group_id: 595858270 }, event)).toBe(true)
    expect(matchEventFilter({ notice_type: 'group_admin' }, event)).toBe(false)
  })

  it('forwards nt/group-owner-changed through Onebot11Adapter', async () => {
    const { root, dispatched } = await createAdapterHarness()
    root.emit('nt/group-owner-changed', {
      groupCode: 595858270,
      oldOwnerUin: 10001,
      oldOwnerUid: 'u_10001',
      newOwnerUin: 20002,
      newOwnerUid: 'u_20002',
    })

    expect(dispatched).toHaveLength(1)
    expect(dispatched[0]).toBeInstanceOf(OB11GroupTransferEvent)
    expect(dispatched[0]).toMatchObject({
      post_type: 'notice',
      notice_type: 'group_transfer',
      group_id: 595858270,
      operator_id: 10001,
      user_id: 20002,
    })
  })
})

describe('OB11GroupCallEvent (#808)', () => {
  it('constructs expected fields, omits undefined optionals, and matches filters', () => {
    const full = new OB11GroupCallEvent(595858270, 10001, 'video', 'start', {
      roomId: '9876543210',
      onlineCount: 2,
      memberUins: [10001, 10002],
    })
    expect(full.post_type).toBe('notice')
    expect(full.notice_type).toBe('group_call')
    expect(full.sub_type).toBe('start')
    expect(full.group_id).toBe(595858270)
    expect(full.user_id).toBe(10001)
    expect(full.call_type).toBe('video')
    expect(full.room_id).toBe('9876543210')
    expect(full.online_count).toBe(2)
    expect(full.member_uins).toEqual([10001, 10002])
    expect(full.getSummaryEventName()).toBe('notice.group_call')

    expect(matchEventFilter({ post_type: 'notice', notice_type: 'group_call', sub_type: 'start' }, full)).toBe(true)
    expect(matchEventFilter({ notice_type: 'group_call', call_type: 'video' }, full)).toBe(true)
    expect(matchEventFilter({ notice_type: 'group_call', sub_type: 'end' }, full)).toBe(false)

    const minimal = new OB11GroupCallEvent(595858270, 10001, 'voice', 'invite')
    expect('room_id' in minimal).toBe(false)
    expect('online_count' in minimal).toBe(false)
    expect('member_uins' in minimal).toBe(false)
  })

  it('forwards nt/group-call through Onebot11Adapter', async () => {
    const { root, dispatched } = await createAdapterHarness()
    const spy = vi.fn()
    root.on('nt/group-call', spy)

    root.emit('nt/group-call', {
      groupCode: 595858270,
      operatorUin: 10001,
      operatorUid: 'u_10001',
      callType: 'voice',
      action: 'start',
      onlineCount: 1,
      memberUins: [10001],
    })
    root.emit('nt/group-call', {
      groupCode: 595858270,
      operatorUin: 10002,
      operatorUid: 'u_10002',
      callType: 'video',
      action: 'invite',
      roomId: '54321',
    })

    expect(spy).toHaveBeenCalledTimes(2)
    expect(dispatched).toHaveLength(2)
    expect(dispatched[0]).toBeInstanceOf(OB11GroupCallEvent)
    expect(dispatched[0]).toMatchObject({
      post_type: 'notice',
      notice_type: 'group_call',
      sub_type: 'start',
      group_id: 595858270,
      user_id: 10001,
      call_type: 'voice',
      online_count: 1,
      member_uins: [10001],
    })
    expect('room_id' in dispatched[0]).toBe(false)

    expect(dispatched[1]).toBeInstanceOf(OB11GroupCallEvent)
    expect(dispatched[1]).toMatchObject({
      post_type: 'notice',
      notice_type: 'group_call',
      sub_type: 'invite',
      group_id: 595858270,
      user_id: 10002,
      call_type: 'video',
      room_id: '54321',
    })
    expect('online_count' in dispatched[1]).toBe(false)
    expect('member_uins' in dispatched[1]).toBe(false)
  })
})
