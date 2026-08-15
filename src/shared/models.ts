// 可用模型筛选规则（main/models.ts 拉取后调用，规则单一维护点）
import type { ModelLists } from './types'

/**
 * ASR 模型：仅保留 qwen ASR realtime 家族（如 qwen3-asr-flash-realtime）。
 * 本应用的 ASR 客户端实现的是 /realtime 端点的 OpenAI Realtime 风格协议；
 * paraformer / fun-asr 等走 /inference 协议的模型无法使用，故排除。
 */
export function filterAsrModels(ids: string[]): string[] {
  return ids.filter((id) => /asr/i.test(id) && /realtime/i.test(id))
}

/** MT 模型：qwen-mt 系列（chat/completions + translation_options 调用方式） */
export function filterMtModels(ids: string[]): string[] {
  return ids.filter((id) => id.startsWith('qwen-mt-'))
}

/** LiveTranslate 同传模型（/realtime 协议，语音输入同时流式输出原文+译文） */
export function filterLtModels(ids: string[]): string[] {
  return ids.filter((id) => /livetranslate/i.test(id) && /realtime/i.test(id))
}

export function filterModelLists(ids: string[]): ModelLists {
  return { asr: filterAsrModels(ids), lt: filterLtModels(ids), mt: filterMtModels(ids) }
}
