import { EventEmitter } from 'node:events'
import WebSocket from 'ws'
import type { AsrClient, AsrSessionOptions } from './types'

const WS_BASE = 'wss://dashscope.aliyuncs.com/api-ws/v1/realtime'

/**
 * 构造 session.update 事件。
 * 字段结构依据百炼官方文档与实时协议实测（modalities/input_audio_format/sample_rate/
 * input_audio_transcription/turn_detection 已联调验证）：
 * - asr 模式（qwen3-asr-flash-realtime）：仅识别，input_audio_transcription 携带语种
 * - livetranslate 模式（qwen*-livetranslate-flash-realtime）：同传，input_audio_transcription
 *   为内嵌 ASR 配置（返回原文），translation.language 为目标语种；译文经 response.text.* 流式返回。
 *   官方字段名仍在调整，如需改动集中在此函数。
 */
export function buildSessionUpdateEvent(opts: AsrSessionOptions): Record<string, unknown> {
  const base = {
    modalities: ['text'], // 只要文本输出，避免服务端生成语音（额外计费且用不上）
    input_audio_format: 'pcm',
    sample_rate: 16000,
    turn_detection: {
      type: 'server_vad',
      threshold: opts.vadThreshold,
      silence_duration_ms: opts.vadSilenceMs
    }
  }
  if (opts.mode === 'livetranslate') {
    return {
      event_id: `event_${Date.now()}`,
      type: 'session.update',
      session: {
        ...base,
        input_audio_transcription: {
          model: opts.transcriptionModel ?? 'qwen3-asr-flash-realtime',
          // 语种为 null（auto）时不下发 language 字段，由服务端自动检测
          ...(opts.language ? { language: opts.language } : {})
        },
        translation: { language: opts.targetLang ?? 'zh' }
      }
    }
  }
  return {
    event_id: `event_${Date.now()}`,
    type: 'session.update',
    session: {
      ...base,
      input_audio_transcription: opts.language ? { language: opts.language } : {}
    }
  }
}

/** qwen3-asr-flash-realtime WebSocket 客户端（OpenAI Realtime 风格事件协议） */
export class DashscopeAsrClient extends EventEmitter implements AsrClient {
  private ws: WebSocket | null = null
  private sessionReady = false

  constructor(private opts: AsrSessionOptions) {
    super()
  }

  connect(): void {
    const url = `${WS_BASE}?model=${encodeURIComponent(this.opts.model)}`
    const ws = new WebSocket(url, {
      headers: {
        Authorization: `Bearer ${this.opts.apiKey}`,
        // 官方示例要求携带该头（OpenAI Realtime 兼容协议标识）
        'OpenAI-Beta': 'realtime=v1'
      }
    })
    this.ws = ws

    ws.on('message', (data) => this.onMessage(data.toString()))
    ws.on('error', (err) => this.emit('error', err))
    ws.on('close', (code, reason) => {
      this.sessionReady = false
      this.emit('close', code, reason.toString())
    })
  }

  appendAudio(base64Pcm: string): void {
    // 会话未配置完成前到达的音频直接丢弃（重连间隙等情况）
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.sessionReady) return
    this.ws.send(
      JSON.stringify({
        event_id: `event_${Date.now()}`,
        type: 'input_audio_buffer.append',
        audio: base64Pcm
      })
    )
  }

  close(): void {
    this.sessionReady = false
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.close(1000, 'client stop')
    }
    this.ws = null
  }

  private onMessage(raw: string): void {
    let msg: { type?: string } & Record<string, unknown>
    try {
      msg = JSON.parse(raw) as typeof msg
    } catch {
      return
    }
    switch (msg.type) {
      case 'session.created':
        // 连接后先收 session.created，再下发会话配置
        this.ws?.send(JSON.stringify(buildSessionUpdateEvent(this.opts)))
        this.sessionReady = true
        this.emit('open')
        break
      case 'conversation.item.input_audio_transcription.text': {
        // 中间结果：text 为已稳定部分，stash 为未稳定尾部，拼接展示
        const text = String(msg['text'] ?? '') + String(msg['stash'] ?? '')
        this.emit('interim', text, msg['item_id'] as string | undefined)
        break
      }
      case 'conversation.item.input_audio_transcription.completed':
        this.emit('final', String(msg['transcript'] ?? ''), msg['item_id'] as string | undefined)
        break
      case 'conversation.item.created': {
        // 同传模式：翻译消息项的 previous_item_id 等于同一片段的原文消息项 id，借此关联原文/译文
        const item = msg['item'] as { id?: string } | undefined
        const prev = msg['previous_item_id'] as string | undefined
        if (item?.id && prev) this.emit('item-linked', item.id, prev)
        break
      }
      case 'response.text.text': {
        // 同传译文中间结果：text 已确认 + stash 临时部分，拼接展示（说话过程中即开始推送）
        const text = String(msg['text'] ?? '') + String(msg['stash'] ?? '')
        this.emit('translation-interim', text, msg['item_id'] as string | undefined)
        break
      }
      case 'response.text.done':
        this.emit('translation-final', String(msg['text'] ?? ''), msg['item_id'] as string | undefined)
        break
      case 'error': {
        const detail = (msg['error'] as { message?: string } | undefined)?.message
        this.emit('error', new Error(detail ?? raw.slice(0, 200)))
        break
      }
      default:
        // session.updated / input_audio_buffer.speech_started / speech_stopped / response.* 等暂不处理
        break
    }
  }
}
