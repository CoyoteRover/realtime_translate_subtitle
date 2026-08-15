import { findLanguage } from '../shared/languages'
import type { AppConfig, RuntimeState, SubtitleEvent } from '../shared/types'
import { DashscopeAsrClient } from './asr/dashscopeRealtime'
import type { ConfigStore } from './config'
import { QwenMtTranslator } from './mt/qwenMt'

/** Pipeline 对外部（窗口/配置）的依赖，以回调注入避免循环引用 */
export interface PipelineDeps {
  config: ConfigStore
  sendSubtitle(ev: SubtitleEvent): void
  clearSubtitle(): void
  setState(state: RuntimeState): void
  controlCapture(cmd: 'start' | 'stop'): void
}

const MAX_RECONNECT = 5
/** qwenmt 引擎下中间结果节流重译的最小间隔（毫秒） */
const INTERIM_TRANSLATE_INTERVAL_MS = 400
/** lastSourceText 的容量上限（句），防止长会话缓慢增长 */
const MAX_TRACKED_SENTENCES = 50

/**
 * 管线调度：采集 PCM → 识别会话 → 浮窗；响应开关与配置变更。
 * 两种翻译引擎：
 *  - livetranslate：同传模型单连接，原文/译文都经 WS 流式推送（边听边译）
 *  - qwenmt：ASR + qwen-mt HTTP，整句翻译 + 中间结果节流重译
 */
export class Pipeline {
  private running = false
  private state: RuntimeState = { running: false, status: '已停止' }
  private asr: DashscopeAsrClient | null = null
  private reconnectAttempts = 0
  private reconnectTimer: NodeJS.Timeout | null = null
  private lastError = ''
  private currentId: string | null = null
  private seq = 0
  // 同传模式的句子关联：原文 item_id → 句子 id；译文 item_id → 原文 item_id；句子 id → 最近原文
  private sentenceIds = new Map<string, string>()
  private itemLinks = new Map<string, string>()
  private lastSourceText = new Map<string, string>()
  // qwenmt 引擎的中间结果节流重译状态
  private pendingInterim: { id: string; text: string } | null = null
  private interimTimer: NodeJS.Timeout | null = null
  private interimTranslating = false
  private lastInterimTranslateAt = 0

  constructor(private deps: PipelineDeps) {}

  getState(): RuntimeState {
    return this.state
  }

  isRunning(): boolean {
    return this.running
  }

  start(): void {
    if (this.running) return
    const cfg = this.deps.config.getAll()
    if (!cfg.recognitionEnabled) {
      this.setState({ running: false, status: '识别开关已关闭' })
      return
    }
    if (!cfg.apiKey) {
      this.setState({ running: false, status: '请先填写 API Key' })
      return
    }
    this.running = true
    this.reconnectAttempts = 0
    this.lastError = ''
    this.deps.clearSubtitle()
    this.deps.controlCapture('start')
    this.setState({ running: true, status: '正在连接…' })
    this.openAsrSession()
  }

  stop(status = '已停止'): void {
    this.running = false
    this.clearReconnectTimer()
    this.clearInterimTranslate()
    this.closeAsr()
    this.deps.controlCapture('stop')
    this.currentId = null
    this.sentenceIds.clear()
    this.itemLinks.clear()
    this.lastSourceText.clear()
    this.setState({ running: false, status })
  }

  /** 采集进程上行的一块 PCM16（16kHz/单声道） */
  onAudioChunk(chunk: ArrayBuffer | Uint8Array): void {
    if (!this.running || !this.asr) return
    const u8 = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk)
    this.asr.appendAudio(Buffer.from(u8).toString('base64'))
  }

  onCaptureError(message: string): void {
    this.stop(`采集失败: ${message}`)
  }

  /** 配置变更：语言/VAD/模型/引擎等会话级参数在运行中修改 → 自动重开识别会话 */
  onConfigChanged(next: AppConfig, prev: AppConfig): void {
    // 运行中关闭识别开关 = 停止整个管线（采集 + 识别）
    if (this.running && prev.recognitionEnabled && !next.recognitionEnabled) {
      this.stop('已停止（识别开关已关闭）')
      return
    }
    const restartKeys: (keyof AppConfig)[] = [
      'apiKey',
      'asrModel',
      'ltModel',
      'translationEngine',
      // 翻译开关与目标语言是同传会话配置的一部分，变更需重建会话
      'translationEnabled',
      'sourceLang',
      'targetLang',
      'vadSilenceMs',
      'vadThreshold'
    ]
    const needRestart = restartKeys.some((k) => next[k] !== prev[k])
    if (this.running && needRestart) {
      this.reconnectAttempts = 0
      this.clearReconnectTimer()
      this.clearInterimTranslate()
      this.closeAsr()
      this.setState({ running: true, status: '参数已更新，重新连接…' })
      this.openAsrSession()
    }
    // mtModel 在每次翻译调用时实时读取、字号/透明度由配置广播即时生效，均无需重连
  }

  private openAsrSession(): void {
    const cfg = this.deps.config.getAll()
    // 翻译开关关闭时一律退化为纯识别会话（同传模型不带翻译配置只会白跑翻译）
    const useLiveTranslate = cfg.translationEnabled && cfg.translationEngine === 'livetranslate'
    const asr = new DashscopeAsrClient({
      apiKey: cfg.apiKey,
      model: useLiveTranslate ? cfg.ltModel : cfg.asrModel,
      language: findLanguage(cfg.sourceLang)?.asrCode ?? null,
      mode: useLiveTranslate ? 'livetranslate' : 'asr',
      targetLang: findLanguage(cfg.targetLang)?.asrCode ?? 'zh',
      vadSilenceMs: cfg.vadSilenceMs,
      vadThreshold: cfg.vadThreshold
    })
    this.asr = asr

    asr.on('open', () => {
      this.reconnectAttempts = 0
      this.setState({ running: true, status: '识别中…' })
    })
    asr.on('interim', (text: string, itemId?: string) => this.handleInterim(text, itemId))
    asr.on('final', (text: string, itemId?: string) => {
      const id = this.resolveSentenceId(itemId) ?? this.currentId ?? this.nextId()
      this.finishSentence(id, text)
    })
    // 同传模式：译文消息项与原文消息项的关联（previous_item_id = 原文 item_id）
    asr.on('item-linked', (transItemId: string, asrItemId: string) => {
      this.itemLinks.set(transItemId, asrItemId)
    })
    asr.on('translation-interim', (text: string, itemId?: string) => {
      const id = this.resolveSentenceId(itemId) ?? this.currentId
      if (!id || !text.trim()) return
      this.deps.sendSubtitle({
        id,
        kind: 'interim',
        sourceText: this.lastSourceText.get(id) ?? '',
        translatedText: text
      })
    })
    asr.on('translation-final', (text: string, itemId?: string) => {
      const id = this.resolveSentenceId(itemId) ?? this.currentId
      if (!id) return
      this.deps.sendSubtitle({
        id,
        kind: 'final',
        sourceText: this.lastSourceText.get(id) ?? '',
        translatedText: text
      })
      // 译文落定后清理该句的关联映射
      if (itemId) {
        const asrItemId = this.itemLinks.get(itemId)
        this.itemLinks.delete(itemId)
        if (asrItemId) this.sentenceIds.delete(asrItemId)
      }
      this.lastSourceText.delete(id)
    })
    asr.on('error', (err: Error) => {
      this.lastError = err.message
    })
    asr.on('close', (code: number, reason: string) => {
      if (this.asr === asr) this.asr = null
      if (reason) this.lastError = reason
      else if (code && code !== 1000) this.lastError = `WS 关闭码 ${code}`
      // 运行状态下断线 → 指数退避自动重连
      if (this.running) this.scheduleReconnect()
    })
    asr.connect()
  }

  /** 由服务端消息项 id 解析句子 id（无 itemId 时返回 undefined，走 currentId 兜底逻辑） */
  private resolveSentenceId(itemId?: string): string | undefined {
    if (!itemId) return undefined
    // 译文消息项 → 原文消息项 → 句子 id
    const asrItemId = this.itemLinks.get(itemId) ?? itemId
    return this.sentenceIds.get(asrItemId)
  }

  /** 原文中间结果：更新浮窗原文；qwenmt 引擎时顺带调度节流重译 */
  private handleInterim(text: string, itemId?: string): void {
    if (!text.trim()) return
    const id = this.resolveSentenceId(itemId) ?? this.currentId ?? this.nextId()
    if (itemId) this.sentenceIds.set(itemId, id)
    this.currentId = id
    this.rememberSource(id, text)
    this.deps.sendSubtitle({ id, kind: 'interim', sourceText: text })
    const cfg = this.deps.config.getAll()
    if (cfg.translationEnabled && cfg.translationEngine === 'qwenmt') {
      this.scheduleInterimTranslate(id, text)
    }
  }

  /** 一句话落定：显示最终原文；qwenmt 引擎触发整句翻译 */
  private finishSentence(id: string, text: string): void {
    const sourceText = text.trim()
    if (!sourceText) return
    if (this.currentId === id) this.currentId = null
    this.rememberSource(id, sourceText)
    this.clearInterimTranslate()
    this.deps.sendSubtitle({ id, kind: 'final', sourceText })
    const cfg = this.deps.config.getAll()
    if (!cfg.translationEnabled || cfg.translationEngine !== 'qwenmt') return
    const sourceLang = findLanguage(cfg.sourceLang)?.mtCode ?? 'auto'
    const targetLang = findLanguage(cfg.targetLang)?.mtCode ?? 'Chinese'
    new QwenMtTranslator(cfg.apiKey, cfg.mtModel)
      .translate(sourceText, sourceLang, targetLang)
      .then((translated) => {
        if (!this.running) return
        this.deps.sendSubtitle({ id, kind: 'final', sourceText, translatedText: translated })
      })
      .catch((err) => {
        // 翻译失败不阻断识别：仅记录日志，浮窗保留原文
        console.error('[mt] 翻译失败:', err)
      })
      .finally(() => {
        this.lastSourceText.delete(id)
      })
  }

  /** qwenmt 引擎：中间结果节流重译（每隔 INTERVAL 最多一次，期间变化合并到下一次） */
  private scheduleInterimTranslate(id: string, text: string): void {
    this.pendingInterim = { id, text }
    if (this.interimTimer || this.interimTranslating) return
    const wait = Math.max(
      0,
      INTERIM_TRANSLATE_INTERVAL_MS - (Date.now() - this.lastInterimTranslateAt)
    )
    this.interimTimer = setTimeout(() => {
      this.interimTimer = null
      void this.fireInterimTranslate()
    }, wait)
  }

  private async fireInterimTranslate(): Promise<void> {
    const pending = this.pendingInterim
    this.pendingInterim = null
    if (!pending || !this.running) return
    const cfg = this.deps.config.getAll()
    const sourceLang = findLanguage(cfg.sourceLang)?.mtCode ?? 'auto'
    const targetLang = findLanguage(cfg.targetLang)?.mtCode ?? 'Chinese'
    this.interimTranslating = true
    this.lastInterimTranslateAt = Date.now()
    try {
      const translated = await new QwenMtTranslator(cfg.apiKey, cfg.mtModel, 10_000).translate(
        pending.text,
        sourceLang,
        targetLang
      )
      // 仅当该句仍是当前句时应用，避免乱序响应覆盖新句子
      if (this.running && pending.id === this.currentId) {
        this.deps.sendSubtitle({
          id: pending.id,
          kind: 'interim',
          sourceText: pending.text,
          translatedText: translated
        })
      }
    } catch (err) {
      console.warn('[mt] 中间结果翻译失败（已忽略）:', err instanceof Error ? err.message : err)
    } finally {
      this.interimTranslating = false
      // 翻译期间文本又有变化：立即补一轮
      // （pendingInterim 在 await 期间可能被 scheduleInterimTranslate 更新，
      //   TS 的属性窄化跟踪不到，需显式断言）
      const latest = this.pendingInterim as { id: string; text: string } | null
      if (latest) this.scheduleInterimTranslate(latest.id, latest.text)
    }
  }

  private clearInterimTranslate(): void {
    if (this.interimTimer) {
      clearTimeout(this.interimTimer)
      this.interimTimer = null
    }
    this.pendingInterim = null
  }

  private rememberSource(id: string, text: string): void {
    this.lastSourceText.set(id, text)
    if (this.lastSourceText.size > MAX_TRACKED_SENTENCES) {
      const oldest = this.lastSourceText.keys().next().value
      if (oldest !== undefined) this.lastSourceText.delete(oldest)
    }
  }

  private closeAsr(): void {
    if (this.asr) {
      this.asr.removeAllListeners() // 防止主动关闭触发的 close 事件被当成断线重连
      this.asr.close()
      this.asr = null
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= MAX_RECONNECT) {
      this.stop(`连接失败: ${this.lastError || '重连多次未成功'}`)
      return
    }
    const delay = 1000 * 2 ** this.reconnectAttempts // 1s / 2s / 4s / 8s / 16s
    this.reconnectAttempts += 1
    this.setState({
      running: true,
      status: `连接断开，${delay / 1000} 秒后重连（${this.reconnectAttempts}/${MAX_RECONNECT}）…`
    })
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (this.running) this.openAsrSession()
    }, delay)
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  private nextId(): string {
    return `s${Date.now()}-${++this.seq}`
  }

  private setState(state: RuntimeState): void {
    this.state = state
    this.deps.setState(state)
  }
}
