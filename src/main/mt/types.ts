// 翻译器抽象：qwen-mt-flash 是首个实现，后续可扩展其他厂商
export interface Translator {
  /**
   * @param sourceLang qwen-mt 语种英文全称或 'auto'
   * @param targetLang qwen-mt 语种英文全称
   */
  translate(text: string, sourceLang: string, targetLang: string): Promise<string>
}
