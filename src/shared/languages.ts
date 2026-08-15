// 语种列表与 ASR / MT 代码映射的单一维护点
// - asrCode：qwen3-asr-flash-realtime 的 session.input_audio_transcription.language；auto 时为 null（不下发该字段，服务端自动检测）
// - mtCode：qwen-mt 的 translation_options 语种，官方要求英文全称（source_lang 支持 auto）
export interface LanguageOption {
  code: string // 内部统一代码（配置存储值）
  label: string // 界面显示名
  asrCode: string | null
  mtCode: string
}

export const LANGUAGES: LanguageOption[] = [
  { code: 'auto', label: '自动检测', asrCode: null, mtCode: 'auto' },
  { code: 'zh', label: '中文', asrCode: 'zh', mtCode: 'Chinese' },
  { code: 'en', label: '英语', asrCode: 'en', mtCode: 'English' },
  { code: 'ja', label: '日语', asrCode: 'ja', mtCode: 'Japanese' },
  { code: 'ko', label: '韩语', asrCode: 'ko', mtCode: 'Korean' },
  { code: 'yue', label: '粤语', asrCode: 'yue', mtCode: 'Cantonese' },
  { code: 'de', label: '德语', asrCode: 'de', mtCode: 'German' },
  { code: 'fr', label: '法语', asrCode: 'fr', mtCode: 'French' },
  { code: 'es', label: '西班牙语', asrCode: 'es', mtCode: 'Spanish' },
  { code: 'ru', label: '俄语', asrCode: 'ru', mtCode: 'Russian' }
]

/** 目标语言不允许 auto */
export const TARGET_LANGUAGES: LanguageOption[] = LANGUAGES.filter((l) => l.code !== 'auto')

export function findLanguage(code: string): LanguageOption | undefined {
  return LANGUAGES.find((l) => l.code === code)
}
