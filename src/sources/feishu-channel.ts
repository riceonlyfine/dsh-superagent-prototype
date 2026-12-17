/** Feishu outbound channel: posts threaded bot replies and constructs chat deep links. */
import type { OutboundMessage } from '../core/index.ts'
import { CliError } from '../infra/commands.ts'
import { checkedImText } from '../infra/text.ts'
import type { SourceContext } from './host.ts'
import type { ChannelLink, ChannelLinks } from './kind.ts'
import { feishuTriggerId } from './feishu-trigger.ts'

/** Feishu or Lark AppLink that opens a chat; used when the message's own link was not delivered with the event. */
export const feishuChatLink = (brand: 'feishu' | 'lark', chatId: string): string =>
  `https://applink.${brand === 'lark' ? 'larksuite.com' : 'feishu.cn'}/client/chat/open?openChatId=${encodeURIComponent(chatId)}`
/**
 * True when Feishu permanently rejects a reply because the target message was recalled, withdrawn, or not found.
 * Only a Feishu response carrying one of these error codes means the target message is gone; timeouts or crashes do not.
 */
const gone = (error: unknown): boolean => error instanceof CliError && error.code !== undefined && (error.code === 230011
  || /withdrawn/i.test(error.message) || (Math.floor(error.code / 100) === 2300 && /not found/i.test(error.message)))
/** True when Feishu refuses a topic reply to the target message (230001, "this message not support reply_in_thread"). */
const noThread = (error: unknown): boolean => error instanceof CliError && error.code === 230001 && /reply_in_thread/i.test(error.message)
/**
 * Replies in the topic of the target message, or, where Feishu refuses a topic reply to it, as a quoted reply in its chat.
 * Feishu keeps at most one reply per idempotency key (the outgoing message's `message.id`); a refused topic reply created
 * nothing, so the quoted reply reuses the key.
 */
export async function sendFeishu(host: Pick<SourceContext, 'commands'>, message: OutboundMessage): Promise<'sent' | 'gone'> {
  const messageId = message.channel.address.messageId
  if (!messageId) throw new Error('Missing Feishu reply target')
  const text = checkedImText(message.text)
  const reply = (thread: boolean) => ['im', '+messages-reply', '--message-id', messageId, '--markdown', text,
    ...thread ? ['--reply-in-thread'] : [], '--idempotency-key', message.id]
  try {
    try { await host.commands.lark(reply(true)) }
    catch (error) {
      if (!noThread(error)) throw error
      await host.commands.lark(reply(false))
    }
  } catch (error) {
    if (gone(error)) return 'gone'
    throw error
  }
  return 'sent'
}
/**
 * Adds the bot's emoji reaction (a Feishu emoji type, such as `OK`) to the target message. A reaction is a courtesy: one
 * Feishu refuses, such as for a recalled message or a missing reaction permission, settles as gone rather than retrying;
 * a failure without a Feishu error code, such as a timeout, retries.
 */
export async function reactFeishu(host: Pick<SourceContext, 'commands'>, message: OutboundMessage): Promise<'sent' | 'gone'> {
  const messageId = message.channel.address.messageId
  if (!messageId) throw new Error('Missing Feishu reaction target')
  const data = JSON.stringify({ reaction_type: { emoji_type: message.text } })
  try { await host.commands.lark(['im', 'reactions', 'create', '--message-id', messageId, '--data', data]) }
  catch (error) {
    if (error instanceof CliError && error.code !== undefined) return 'gone'
    throw error
  }
  return 'sent'
}
/** Fallback chat link on the bot's brand; the message's own deep link on its Trigger is preferred when available. */
export const feishuLink = (address: Record<string, string>, links: ChannelLinks): ChannelLink => ({
  url: feishuChatLink(links.feishu?.brand ?? 'feishu', address.chatId ?? ''), label: { zh: '飞书消息', en: 'Feishu message' },
  ...address.messageId ? { triggerId: feishuTriggerId(address.messageId) } : {},
})
