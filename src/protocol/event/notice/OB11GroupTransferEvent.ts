import { OB11GroupNoticeEvent } from './OB11GroupNoticeEvent'

export class OB11GroupTransferEvent extends OB11GroupNoticeEvent {
  notice_type = 'group_transfer'
  group_id: number
  user_id: number
  operator_id: number

  constructor(groupId: number, newOwnerId: number, oldOwnerId: number) {
    super()
    this.group_id = groupId
    this.user_id = newOwnerId
    this.operator_id = oldOwnerId
  }
}
