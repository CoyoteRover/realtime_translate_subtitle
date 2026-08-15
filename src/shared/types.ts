// 跨进程共享类型定义

/** 字幕事件：interim 为识别中间结果（灰显），final 为落定句 */
export interface SubtitleEvent {
  id: string
  kind: 'interim' | 'final'
  sourceText: string
  translatedText?: string
}

export interface OverlayBounds {
  x: number
  y: number
  width: number
  height: number
}

/** 全部配置项（electron-store 持久化） */
export interface AppConfig {
  apiKey: string // DASHSCOPE_API_KEY
  /** 翻译引擎：livetranslate=实时同传模型（边听边译，单 WS 出原文+译文）；qwenmt=ASR + qwen-mt（整句翻译 + 中间结果节流重译） */
  translationEngine: 'livetranslate' | 'qwenmt'
  asrModel: string
  /** LiveTranslate 同传模型名（translationEngine 为 livetranslate 时作为 WS 会话模型） */
  ltModel: string
  mtModel: string
  sourceLang: string // 内部语种代码，auto 为自动检测
  targetLang: string
  recognitionEnabled: boolean
  translationEnabled: boolean
  vadSilenceMs: number // VAD 断句静音时长（400–2000）
  vadThreshold: number // VAD 灵敏度（0–1）
  fontSize: number
  overlayOpacity: number
  overlayBounds: OverlayBounds | null
}

/** 运行状态（展示在控制面板状态栏） */
export interface RuntimeState {
  running: boolean
  status: string
}

/** 可用模型列表（已按协议兼容性筛选） */
export interface ModelLists {
  asr: string[]
  /** LiveTranslate 同传模型（/realtime 协议，同时输出原文+译文） */
  lt: string[]
  mt: string[]
}

export interface TestConnectionResult {
  ok: boolean
  message: string
  /** 测试成功时附带可用模型列表（获取失败则不携带） */
  models?: ModelLists
}

// ---- preload 暴露给渲染进程的 API 形状（窗口桥，类型安全） ----

export interface CaptureApi {
  onControl(cb: (cmd: 'start' | 'stop') => void): void
  sendAudio(chunk: ArrayBuffer): void
  reportError(message: string): void
}

export interface OverlayApi {
  onSubtitle(cb: (ev: SubtitleEvent) => void): void
  onClear(cb: () => void): void
  onConfig(cb: (cfg: AppConfig) => void): void
  onDragMode(cb: (on: boolean) => void): void
}

export interface ControlApi {
  getConfig(): Promise<AppConfig>
  setConfig(patch: Partial<AppConfig>): Promise<AppConfig>
  testConnection(): Promise<TestConnectionResult>
  getModelLists(): Promise<ModelLists>
  start(): Promise<void>
  stop(): Promise<void>
  setDragMode(on: boolean): void
  onRuntimeState(cb: (state: RuntimeState) => void): void
}
