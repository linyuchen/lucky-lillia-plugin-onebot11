import { OB11GroupNoticeEvent } from './OB11GroupNoticeEvent'
import type { GroupCallAction, GroupCallMediaType } from '@luckylillia-dev/plugin-nt-protocol/api'

export type GroupCallSubType = GroupCallAction

export interface OB11GroupCallExtra {
  roomId?: string
  onlineCount?: number
  memberUins?: number[]
}

export class OB11GroupCallEvent extends OB11GroupNoticeEvent {
  notice_type = 'group_call'
  sub_type: GroupCallSubType
  group_id: number
  user_id: number
  call_type: GroupCallMediaType
  declare room_id?: string
  declare online_count?: number
  declare member_uins?: number[]

  constructor(
    groupId: number,
    userId: number,
    callType: GroupCallMediaType,
    subType: GroupCallSubType,
    extra?: OB11GroupCallExtra,
  ) {
    super()
    this.group_id = groupId
    this.user_id = userId
    this.call_type = callType
    this.sub_type = subType
    if (extra?.roomId !== undefined) this.room_id = extra.roomId
    if (extra?.onlineCount !== undefined) this.online_count = extra.onlineCount
    if (extra?.memberUins !== undefined) this.member_uins = extra.memberUins
  }
}
