import { filterModelLists } from '../shared/models'
import type { ModelLists } from '../shared/types'

const MODELS_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1/models'

/** 拉取当前 API Key 可见的全部模型，并筛选出本应用协议兼容的 ASR / MT 模型 */
export async function fetchModelLists(apiKey: string): Promise<ModelLists> {
  const resp = await fetch(MODELS_URL, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(15_000)
  })
  if (!resp.ok) {
    const body = await resp.text().catch(() => '')
    throw new Error(`HTTP ${resp.status}: ${body.slice(0, 200)}`)
  }
  const data = (await resp.json()) as { data?: { id?: string }[] }
  const ids = (data.data ?? [])
    .map((m) => m.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
  return filterModelLists(ids)
}
