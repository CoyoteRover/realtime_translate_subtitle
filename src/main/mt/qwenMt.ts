import type { Translator } from './types'

const MT_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'

/** qwen-mt-flash 机器翻译（OpenAI 兼容 HTTP 端点，Node 24 全局 fetch） */
export class QwenMtTranslator implements Translator {
  constructor(
    private apiKey: string,
    private model: string,
    private timeoutMs = 30_000
  ) {}

  async translate(text: string, sourceLang: string, targetLang: string): Promise<string> {
    let resp: Response
    try {
      resp = await fetch(MT_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: this.model,
          messages: [{ role: 'user', content: text }],
          translation_options: { source_lang: sourceLang, target_lang: targetLang }
        }),
        signal: AbortSignal.timeout(this.timeoutMs)
      })
    } catch (err) {
      // 超时/网络错误统一转成可读信息
      if (err instanceof Error && err.name === 'TimeoutError') {
        throw new Error(`请求超时（${this.timeoutMs / 1000} 秒无响应），请检查网络或代理设置`)
      }
      throw err
    }
    if (!resp.ok) {
      const body = await resp.text().catch(() => '')
      throw new Error(`HTTP ${resp.status}: ${body.slice(0, 200)}`)
    }
    const data = (await resp.json()) as { choices?: { message?: { content?: string } }[] }
    const content = data.choices?.[0]?.message?.content
    if (!content) throw new Error('翻译响应缺少 choices[0].message.content')
    return content.trim()
  }
}
