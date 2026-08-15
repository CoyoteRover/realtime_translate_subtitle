import Store from 'electron-store'
import type { AppConfig } from '../shared/types'

export const DEFAULT_CONFIG: AppConfig = {
  apiKey: '', // DASHSCOPE_API_KEY，控制面板中填写
  translationEngine: 'livetranslate',
  asrModel: 'qwen3-asr-flash-realtime',
  ltModel: 'qwen3.5-livetranslate-flash-realtime',
  mtModel: 'qwen-mt-flash',
  sourceLang: 'auto',
  targetLang: 'zh',
  recognitionEnabled: true,
  translationEnabled: true,
  vadSilenceMs: 600,
  vadThreshold: 0.2,
  fontSize: 28,
  overlayOpacity: 0.85,
  overlayBounds: null
}

/** electron-store 封装：全部配置项的读写 */
export class ConfigStore {
  private store = new Store<AppConfig>({ name: 'config', defaults: DEFAULT_CONFIG })

  getAll(): AppConfig {
    return this.store.store
  }

  set(patch: Partial<AppConfig>): AppConfig {
    // electron-store 的 set(object) 需要完整对象，先合并再整体写入
    this.store.set({ ...this.store.store, ...patch })
    return this.store.store
  }
}
