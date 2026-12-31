import {
  AtType,
  ChatType,
  FaceType,
  GroupMemberRole,
  SendMessageElement,
} from '@luckylillia-dev/plugin-nt-protocol/api'
import {
  OB11MessageData,
  OB11MessageDataType,
  OB11MessageFileBase,
  OB11MessageMixType,
} from '../../types'
import { ElementType, MessageStyle, Peer } from '@luckylillia-dev/plugin-nt-protocol/api'
import { SendElement } from '@luckylillia-dev/plugin-nt-protocol/api'
import { uri2local } from '../../support/utils'
import { Context } from 'cordis'
import { musicCardSignUrl as readMusicCardSignUrl } from '../../host'
import { buildMusicCard, requestMusicCard, CARD_SIGN_URL } from '@luckylillia-dev/plugin-nt-protocol/helpers'
import { randomUUID } from 'node:crypto'
import { message2List } from '../../utils'
import {
  getOB11Extensions,
  type OB11CustomMessageSegment,
  type OB11MessageSegment,
  type OB11OutgoingSegmentResult,
} from '../../extension'

const MAX_SEGMENT_TRANSFORM_DEPTH = 16

function applyOutgoingResult(
  result: OB11OutgoingSegmentResult,
  sendElements: SendMessageElement[],
  deleteAfterSentFiles: string[],
) {
  if (!result) return
  if (Array.isArray(result)) {
    sendElements.push(...result)
    return
  }
  if ('elementType' in result) {
    sendElements.push(result)
    return
  }
  if (result.elements) {
    sendElements.push(...result.elements)
  }
  if (result.deleteAfterSentFiles) {
    for (const file of result.deleteAfterSentFiles) {
      if (!deleteAfterSentFiles.includes(file)) deleteAfterSentFiles.push(file)
    }
  }
}

export interface ForwardDisplayOptions {
  source?: string
  news?: { text: string }[]
  summary?: string
  prompt?: string
}

export async function transformOutgoingSegments(
  ctx: Context,
  messageData: readonly OB11MessageSegment[],
  peer: Peer,
  isInsideForward: boolean,
  depth = 0,
  forwardOptions?: ForwardDisplayOptions,
) {
  if (depth > MAX_SEGMENT_TRANSFORM_DEPTH) {
    throw new Error('OneBot 11 outgoing segment transform recursion limit exceeded')
  }
  const sendElements: SendMessageElement[] = []
  const deleteAfterSentFiles: string[] = []
  const nodes: {
    senderUin: number
    senderName: string
    elements: SendMessageElement[]
    msgSeq: number
    msgTime?: number
    msgStyle?: MessageStyle
  }[] = []
  const extensions = getOB11Extensions(ctx)

  for (const rawSegment of messageData) {
    const customHandler = extensions?.getOutgoingSegmentHandler(rawSegment.type)
    if (customHandler) {
      const result = await customHandler(rawSegment as OB11CustomMessageSegment, {
        ctx,
        peer,
        isInsideForward,
        deleteAfterSentFiles,
        transform: async (nested) => {
          const inner = await transformOutgoingSegments(ctx, nested, peer, isInsideForward, depth + 1)
          for (const file of inner.deleteAfterSentFiles) {
            if (!deleteAfterSentFiles.includes(file)) deleteAfterSentFiles.push(file)
          }
          return inner
        },
      })
      applyOutgoingResult(result, sendElements, deleteAfterSentFiles)
      continue
    }
    const segment = rawSegment as OB11MessageData
    switch (segment.type) {
      case OB11MessageDataType.Text: {
        const text = segment.data?.text
        if (text) {
          sendElements.push(SendElement.text(segment.data!.text))
        }
      }
        break
      case OB11MessageDataType.At: {
        if (!peer) {
          continue
        }
        if (segment.data?.qq) {
          if (segment.data.qq === 'all') {
            const groupCode = peer.peerUid
            let remainAtAllCount = 1
            let isAdmin: boolean = true
            if (groupCode) {
              try {
                remainAtAllCount = (await ctx.ntGroupApi.getGroupRemainAtTimes(+groupCode))
                  .remainAtAllCountForUin
                ctx.logger.info(`群${groupCode}剩余at全体次数`, remainAtAllCount)
                const self = await ctx.ntGroupApi.getGroupMemberByUid(+groupCode, ctx.qqProtocol.selfInfo.uid, false)
                isAdmin = self?.role === GroupMemberRole.Admin || self?.role === GroupMemberRole.Owner
              } catch (e) {
              }
            }
            if (isAdmin && remainAtAllCount > 0) {
              sendElements.push(SendElement.at(0, AtType.All, '@全体成员'))
            }
          }
          else if (peer.chatType === ChatType.Group) {
            const uin = +segment.data.qq
            let display
            if (segment.data.name) {
              display = `@${segment.data.name}`
            } else {
              const info = await ctx.ntGroupApi.getGroupMemberByUin(+peer.peerUid, uin, false)
              display = `@${info?.cardName || info?.nick || ''}`
            }
            sendElements.push(SendElement.at(uin, AtType.One, display))
          }
        }
      }
        break
      case OB11MessageDataType.Reply: {
        if (segment.data?.id) {
          const info = await ctx.store.getMsgInfoByShortId(+segment.data.id)
          if (!info) {
            ctx.logger.warn('回复消息不存在', info)
            continue
          }
          let msg = ctx.store.getMsgByMsgId(info.msgId)
          let srcMsg
          let fetchFromServer = false
          if (!msg) {
            const { msgList } = await ctx.ntMsgApi.getSingleMsg(info.peer, info.msgSeq)
            msg = msgList[0]
            fetchFromServer = true
          }
          if (msg) {
            if (isInsideForward) {
              if (msg.rawPb) {
                srcMsg = Buffer.from(msg.rawPb, 'hex')
              } else if (!fetchFromServer) {
                const { msgList } = await ctx.ntMsgApi.getSingleMsg(info.peer, info.msgSeq)
                srcMsg = msgList[0]?.rawPb ? Buffer.from(msgList[0].rawPb, 'hex') : undefined
              }
            }
            sendElements.push(SendElement.reply(
              msg.msgSeq,
              msg.senderUin,
              msg.senderUid,
              msg.msgTime,
              msg.clientSeq,
              srcMsg
            ))
          }
        }
      }
        break
      case OB11MessageDataType.Face: {
        const faceId = segment.data?.id
        const faceType: FaceType | undefined = segment.data?.sub_type
        if (faceId) {
          sendElements.push(SendElement.face(+faceId, faceType))
        }
      }
        break
      case OB11MessageDataType.Mface: {
        sendElements.push(
          SendElement.mface(
            +segment.data.emoji_package_id,
            segment.data.emoji_id,
            segment.data.key,
            segment.data.summary,
          ),
        )
      }
        break
      case OB11MessageDataType.Image: {
        const res = await SendElement.pic(
          ctx,
          (await handleOb11RichMedia(ctx, segment, deleteAfterSentFiles)).path,
          segment.data.summary ?? '',
          Number(segment.data.subType) || 0
        )
        sendElements.push(res)
      }
        break
      case OB11MessageDataType.Video: {
        const { path } = await handleOb11RichMedia(ctx, segment, deleteAfterSentFiles)
        let thumb = segment.data.cover ?? segment.data.thumb
        if (thumb) {
          const uri2LocalRes = await uri2local(ctx, thumb)
          if (uri2LocalRes.success) {
            if (!uri2LocalRes.isLocal) {
              deleteAfterSentFiles.push(uri2LocalRes.path)
            }
            thumb = uri2LocalRes.path
          } else {
            throw new Error(uri2LocalRes.errMsg)
          }
        }
        const res = await SendElement.video(ctx, path, thumb)
        sendElements.push(res)
      }
        break
      case OB11MessageDataType.Record: {
        const { path } = await handleOb11RichMedia(ctx, segment, deleteAfterSentFiles)
        sendElements.push(await SendElement.ptt(ctx, path))
      }
        break
      case OB11MessageDataType.Json: {
        sendElements.push(SendElement.ark(segment.data.data))
      }
        break
      case OB11MessageDataType.Dice: {
        const resultId = segment.data?.result
        sendElements.push(SendElement.dice(resultId))
      }
        break
      case OB11MessageDataType.Rps: {
        const resultId = segment.data?.result
        sendElements.push(SendElement.rps(resultId))
      }
        break
      case OB11MessageDataType.Contact: {
        const { type, id } = segment.data
        const data = type === 'qq' ? ctx.ntFriendApi.getFriendRecommendContactArk(+id) : ctx.ntGroupApi.getGroupRecommendContactArk(+id)
        sendElements.push(SendElement.ark(await data))
      }
        break
      case OB11MessageDataType.Shake: {
        sendElements.push(SendElement.shake())
      }
        break
      case OB11MessageDataType.Music: {
        const musicCardSignUrl = readMusicCardSignUrl(ctx)
        const { type } = segment.data
        if (!['qq', '163', 'kugou', 'kuwo', 'migu', 'custom'].includes(type)) {
          throw new Error(`不支持的音乐卡片 type ${type}`)
        }
        if (!('id' in segment.data)) {
          if (!segment.data.url) {
            throw new Error('自定义音卡缺少参数url')
          }
          if (!segment.data.title) {
            throw new Error('自定义音卡缺少参数title')
          }
        }
        try {
          // Prefer built-in self-signing; fall back to external musicCardSignUrl (or CARD_SIGN_URL) on failure.
          let card: string
          try {
            const unsigned = await buildMusicCard(segment.data)
            if (typeof ctx.ntMsgApi?.signCard !== 'function') {
              throw new Error('当前 NTQQ 协议插件版本不支持内置卡片自签')
            }
            try {
              card = await ctx.ntMsgApi.signCard(unsigned, peer)
            } catch (e) {
              if (!musicCardSignUrl && CARD_SIGN_URL) {
                card = unsigned
              } else {
                throw e
              }
            }
          } catch (e) {
            if (!musicCardSignUrl) throw e
            ctx.logger.warn(`音乐卡片内置自签失败，回退至外置签名服务：${(e as Error).message}`)
            card = await requestMusicCard(musicCardSignUrl, segment.data)
          }
          sendElements.push(SendElement.ark(card))
        } catch (e) {
          throw new Error(`生成音乐卡片失败：${(e as Error).message}`)
        }
      }
        break
      case OB11MessageDataType.Forward: {
        const resid = segment.data.id
        if (!resid && segment.data.content) {
          const nestedContent = message2List(segment.data.content as unknown as OB11MessageMixType)
          const innerNodes = nestedContent.filter(e => e.type === OB11MessageDataType.Node)
          if (innerNodes.length === 0) {
            continue
          }
          const inner = await transformOutgoingSegments(ctx, innerNodes, peer, true, depth + 1, {
            source: segment.data.source,
            news: segment.data.news,
            summary: segment.data.summary,
            prompt: segment.data.prompt,
          })
          sendElements.push(...inner.sendElements)
          deleteAfterSentFiles.push(...inner.deleteAfterSentFiles)
          break
        }
        const filename = randomUUID()
        const { msgList } = await ctx.ntMsgApi.getForwardedMsgs(resid)
        if (msgList.length === 0) {
          continue
        }
        const source = segment.data.source ?? (msgList[0].chatType === ChatType.Group ?
          '群聊的聊天记录' : '聊天记录')
        const summary = segment.data.summary ?? `查看${msgList.length}条转发消息`
        const news: { text: string }[] = segment.data.news?.length ? segment.data.news : []
        if (!segment.data.news?.length) {
          for (const msg of msgList) {
            if (news.length === 4) continue
            const content = msg.elements.reduce((acc, curr) => {
              let preview
              if (curr.elementType === ElementType.Text) {
                preview = curr.textElement!.content.slice(0, 70)
              } else if (curr.elementType === ElementType.Face) {
                preview = curr.faceElement!.faceText
              } else if (curr.elementType === ElementType.MarketFace) {
                preview = curr.marketFaceElement!.faceName
              } else if (curr.elementType === ElementType.Pic) {
                preview = curr.picElement!.summary || '[图片]'
              } else if (curr.elementType === ElementType.Video) {
                preview = '[视频]'
              } else if (curr.elementType === ElementType.Ptt) {
                preview = '[语音]'
              } else if (curr.elementType === ElementType.Ark) {
                const match = curr.arkElement!.bytesData!.match(/"prompt"\s*:\s*"([^"]*)"/)
                preview = match?.[1] ?? ''
              } else if (curr.elementType === ElementType.MultiForward) {
                preview = '[合并转发]'
              }
              return acc + preview
            }, '')
            news.push({ text: `${msg.sendNickName}: ${content}` })
          }
        }
        const prompt = segment.data.prompt ?? '[聊天记录]'
        const content = JSON.stringify({
          app: 'com.tencent.multimsg',
          config: {
            autosize: 1,
            forward: 1,
            round: 1,
            type: 'normal',
            width: 300
          },
          desc: prompt,
          extra: JSON.stringify({
            filename,
            tsum: 0,
          }),
          meta: {
            detail: {
              news,
              resid,
              source,
              summary,
              uniseq: filename,
            }
          },
          prompt,
          ver: '0.0.0.5',
          view: 'contact'
        })
        sendElements.push(SendElement.ark(content))
      }
        break
      case OB11MessageDataType.Node: {
        const content = segment.data.content ? message2List(segment.data.content) : []
        const inner = await transformOutgoingSegments(ctx, content, peer, true, depth + 1, {
          source: segment.data.source,
          news: segment.data.news,
          summary: segment.data.summary,
          prompt: segment.data.prompt,
        })
        deleteAfterSentFiles.push(...inner.deleteAfterSentFiles)
        const { message_style } = segment.data
        nodes.push({
          senderUin: Number(segment.data.uin ?? segment.data.user_id ?? ctx.qqProtocol.selfInfo.uin),
          senderName: segment.data.name ?? segment.data.nickname ?? ctx.qqProtocol.selfInfo.nick,
          elements: inner.sendElements,
          msgSeq: segment.data.seq as number,
          msgTime: segment.data.time ? +segment.data.time : undefined,
          msgStyle: message_style ? {
            bubbleId: message_style.bubble_id,
            pendantId: message_style.pendant_id,
            fontId: message_style.font_id,
            fontEffectId: message_style.font_effect_id,
            isCsFontEffectEnabled: message_style.is_cs_font_effect_enabled,
            bubbleDiyTextId: message_style.bubble_diy_text_id
          } : undefined
        })
      }
        break
      case OB11MessageDataType.File: {
        const { path, fileName } = await handleOb11RichMedia(ctx, segment, deleteAfterSentFiles)
        sendElements.push(await SendElement.file(ctx, path, fileName))
      }
        break
    }
  }

  if (nodes.length > 0) {
    sendElements.push(SendElement.forward(
      nodes,
      forwardOptions?.source,
      forwardOptions?.news?.length ? forwardOptions.news.map(e => e.text) : undefined,
      forwardOptions?.summary,
      forwardOptions?.prompt,
    ))
  }

  return {
    sendElements,
    deleteAfterSentFiles,
  }
}

async function handleOb11RichMedia(ctx: Context, segment: OB11MessageFileBase, deleteAfterSentFiles: string[]) {
  const res = await uri2local(ctx, segment.data.url || segment.data.file)

  if (!res.success) {
    throw new Error(res.errMsg)
  }

  if (!res.isLocal) {
    deleteAfterSentFiles.push(res.path)
  }

  return { path: res.path, fileName: segment.data.name || res.fileName }
}
