// 控制面板：配置读写、测试连接、启停、运行状态显示
import { LANGUAGES, TARGET_LANGUAGES } from '../../shared/languages'
import type { AppConfig } from '../../shared/types'

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id)
  if (!el) throw new Error(`缺少元素 #${id}`)
  return el as T
}

const apiKey = $<HTMLInputElement>('apiKey')
const testBtn = $<HTMLButtonElement>('testBtn')
const testResult = $<HTMLSpanElement>('testResult')
const sourceLang = $<HTMLSelectElement>('sourceLang')
const targetLang = $<HTMLSelectElement>('targetLang')
const translationEngine = $<HTMLSelectElement>('translationEngine')
const recognitionEnabled = $<HTMLInputElement>('recognitionEnabled')
const translationEnabled = $<HTMLInputElement>('translationEnabled')
const vadSilenceMs = $<HTMLInputElement>('vadSilenceMs')
const vadSilenceVal = $<HTMLElement>('vadSilenceVal')
const vadThreshold = $<HTMLInputElement>('vadThreshold')
const vadThresholdVal = $<HTMLElement>('vadThresholdVal')
const asrModel = $<HTMLSelectElement>('asrModel')
const ltModel = $<HTMLSelectElement>('ltModel')
const mtModel = $<HTMLSelectElement>('mtModel')
const fontSize = $<HTMLInputElement>('fontSize')
const fontSizeVal = $<HTMLElement>('fontSizeVal')
const overlayOpacity = $<HTMLInputElement>('overlayOpacity')
const opacityVal = $<HTMLElement>('opacityVal')
const dragMode = $<HTMLInputElement>('dragMode')
const startBtn = $<HTMLButtonElement>('startBtn')
const stopBtn = $<HTMLButtonElement>('stopBtn')
const status = $<HTMLDivElement>('status')

// 语言下拉：源语言含 auto，目标语言不含
for (const l of LANGUAGES) sourceLang.add(new Option(l.label, l.code))
for (const l of TARGET_LANGUAGES) targetLang.add(new Option(l.label, l.code))

function save(patch: Partial<AppConfig>): void {
  void window.controlApi.setConfig(patch)
}

function refreshValueLabels(): void {
  vadSilenceVal.textContent = vadSilenceMs.value
  vadThresholdVal.textContent = vadThreshold.value
  fontSizeVal.textContent = fontSize.value
  opacityVal.textContent = Number(overlayOpacity.value).toFixed(2)
}

/** 填充模型下拉框；当前配置值不在列表中时保留显示在最前，避免丢配置 */
function fillModelOptions(select: HTMLSelectElement, models: string[], current: string): void {
  const list = [...models]
  if (current && !list.includes(current)) list.unshift(current)
  select.innerHTML = ''
  for (const m of list) select.add(new Option(m, m))
  select.value = current
}

/** 按翻译引擎启用/禁用对应模型下拉框（不用的引擎配置保留但不可改） */
function updateEngineUI(): void {
  const isLiveTranslate = translationEngine.value === 'livetranslate'
  ltModel.disabled = !isLiveTranslate
  asrModel.disabled = isLiveTranslate
  mtModel.disabled = isLiveTranslate
}

async function init(): Promise<void> {
  const cfg = await window.controlApi.getConfig()
  apiKey.value = cfg.apiKey
  sourceLang.value = cfg.sourceLang
  targetLang.value = cfg.targetLang
  translationEngine.value = cfg.translationEngine
  recognitionEnabled.checked = cfg.recognitionEnabled
  translationEnabled.checked = cfg.translationEnabled
  vadSilenceMs.value = String(cfg.vadSilenceMs)
  vadThreshold.value = String(cfg.vadThreshold)
  // 模型下拉框：用主进程缓存的可用模型列表填充（未测试连接过时仅含当前配置值）
  const lists = await window.controlApi.getModelLists()
  fillModelOptions(asrModel, lists.asr, cfg.asrModel)
  fillModelOptions(ltModel, lists.lt, cfg.ltModel)
  fillModelOptions(mtModel, lists.mt, cfg.mtModel)
  fontSize.value = String(cfg.fontSize)
  overlayOpacity.value = String(cfg.overlayOpacity)
  refreshValueLabels()
  updateEngineUI()
}

// ---- 配置项绑定 ----
// 文本类用 change（失焦/回车后保存），显示类滑块用 input（即时生效），
// VAD 滑块用 change（松手才保存，避免拖动过程中反复重连 ASR 会话）
apiKey.addEventListener('change', () => save({ apiKey: apiKey.value.trim() }))
sourceLang.addEventListener('change', () => save({ sourceLang: sourceLang.value }))
targetLang.addEventListener('change', () => save({ targetLang: targetLang.value }))
translationEngine.addEventListener('change', () => {
  save({ translationEngine: translationEngine.value as 'livetranslate' | 'qwenmt' })
  updateEngineUI()
})
recognitionEnabled.addEventListener('change', () =>
  save({ recognitionEnabled: recognitionEnabled.checked })
)
translationEnabled.addEventListener('change', () =>
  save({ translationEnabled: translationEnabled.checked })
)
vadSilenceMs.addEventListener('change', () => save({ vadSilenceMs: Number(vadSilenceMs.value) }))
vadSilenceMs.addEventListener('input', refreshValueLabels)
vadThreshold.addEventListener('change', () => save({ vadThreshold: Number(vadThreshold.value) }))
vadThreshold.addEventListener('input', refreshValueLabels)
asrModel.addEventListener('change', () => {
  const v = asrModel.value.trim()
  if (v) save({ asrModel: v })
})
ltModel.addEventListener('change', () => {
  const v = ltModel.value.trim()
  if (v) save({ ltModel: v })
})
mtModel.addEventListener('change', () => {
  const v = mtModel.value.trim()
  if (v) save({ mtModel: v })
})
fontSize.addEventListener('input', () => {
  refreshValueLabels()
  save({ fontSize: Number(fontSize.value) })
})
overlayOpacity.addEventListener('input', () => {
  refreshValueLabels()
  save({ overlayOpacity: Number(overlayOpacity.value) })
})
// 拖动模式是瞬态 UI 状态，不入库
dragMode.addEventListener('change', () => window.controlApi.setDragMode(dragMode.checked))

// ---- 操作 ----
testBtn.addEventListener('click', () => {
  testBtn.disabled = true
  testResult.className = 'hint'
  testResult.textContent = '测试中（最长约 15 秒）…'
  const showError = (err: unknown): void => {
    testResult.className = 'hint fail'
    testResult.textContent = `连接异常: ${err instanceof Error ? err.message : String(err)}`
  }
  try {
    // 注意：任何失败路径都必须更新界面，否则会永远停在“测试中”
    window.controlApi
      .testConnection()
      .then((r) => {
        testResult.className = `hint ${r.ok ? 'ok' : 'fail'}`
        testResult.textContent = r.message
        // 测试成功后刷新模型下拉框（保持当前选中值）
        if (r.ok && r.models) {
          fillModelOptions(asrModel, r.models.asr, asrModel.value)
          fillModelOptions(ltModel, r.models.lt, ltModel.value)
          fillModelOptions(mtModel, r.models.mt, mtModel.value)
        }
      })
      .catch(showError)
      .finally(() => {
        testBtn.disabled = false
      })
  } catch (err) {
    // preload 桥未就绪（window.controlApi 不存在）等同步异常
    showError(err)
    testBtn.disabled = false
  }
})

startBtn.addEventListener('click', () => void window.controlApi.start())
stopBtn.addEventListener('click', () => void window.controlApi.stop())

window.controlApi.onRuntimeState((s) => {
  status.textContent = s.status
  startBtn.disabled = s.running
  stopBtn.disabled = !s.running
})

void init()
