// ASR 客户端抽象：百炼 /realtime 协议族（qwen3-asr-flash-realtime 与 qwen-livetranslate 同传）是首个实现
export interface AsrSessionOptions {
  apiKey: string
  /** WS URL 上的会话模型：asr 模式为 ASR 模型，livetranslate 模式为同传模型 */
  model: string
  /** 源语种短代码（zh/en/ja…）；null 表示自动检测（session 不下发 language 字段） */
  language: string | null
  /** 会话模式：asr=纯语音识别；livetranslate=实时同传（同时产出原文与增量译文） */
  mode: 'asr' | 'livetranslate'
  /** 同传模式的内嵌 ASR 模型（session.input_audio_transcription.model），默认 qwen3-asr-flash-realtime */
  transcriptionModel?: string
  /** 同传目标语种短代码（session.translation.language，如 zh/en），默认 zh */
  targetLang?: string
  vadSilenceMs: number
  vadThreshold: number
}

export interface AsrClient {
  connect(): void
  /** 发送一块 base64 编码的 PCM16（16kHz/单声道）音频 */
  appendAudio(base64Pcm: string): void
  close(): void
}

// 实现类以 EventEmitter 发出的事件：
//   'open'                会话已配置完成，可接收音频
//   'interim'             (text, itemId?)  原文中间结果
//   'final'               (text, itemId?)  原文最终结果（一句话落定）
//   'item-linked'         (transItemId, asrItemId)  同传译文消息项与原文消息项的关联（仅 livetranslate）
//   'translation-interim' (text, itemId?)  译文中间结果（仅 livetranslate）
//   'translation-final'   (text, itemId?)  译文最终结果（仅 livetranslate）
//   'error'               (err)   服务端 error 事件或底层 WS 错误
//   'close'               (code, reason)  WS 关闭
