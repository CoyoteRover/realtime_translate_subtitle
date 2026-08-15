// 字幕浮窗：当前句原文（interim 灰显、final 落定）+ 译文行，保留最近 2 句历史
import type { AppConfig, SubtitleEvent } from '../../shared/types'

const HISTORY_COUNT = 2

interface Block {
  id: string
  el: HTMLDivElement
  sourceEl: HTMLDivElement
  transEl: HTMLDivElement
}

const root = document.getElementById('subtitle-root') as HTMLDivElement
const blocks: Block[] = []

function createBlock(id: string): Block {
  const el = document.createElement('div')
  el.className = 'line'
  const sourceEl = document.createElement('div')
  sourceEl.className = 'source'
  const transEl = document.createElement('div')
  transEl.className = 'trans'
  el.appendChild(sourceEl)
  el.appendChild(transEl)
  return { id, el, sourceEl, transEl }
}

/** 裁剪到「最近 2 句历史 + 当前句」，并刷新历史样式 */
function refreshLayout(): void {
  while (blocks.length > HISTORY_COUNT + 1) {
    blocks.shift()?.el.remove()
  }
  blocks.forEach((b, i) => {
    b.el.classList.toggle('history', i < blocks.length - 1)
  })
}

function renderEvent(ev: SubtitleEvent): void {
  let block = blocks.find((b) => b.id === ev.id)
  if (!block) {
    block = createBlock(ev.id)
    blocks.push(block)
    root.appendChild(block.el)
  }
  // 译文事件可能先于/独立于原文事件到达，原文为空串时不动原文行
  if (ev.sourceText) block.sourceEl.textContent = ev.sourceText
  block.sourceEl.classList.toggle('interim', ev.kind === 'interim')
  // 译文（含增量译文）后到时按同一 id 更新对应行；interim 译文灰显
  if (ev.translatedText !== undefined) {
    block.transEl.textContent = ev.translatedText
    block.transEl.classList.toggle('interim', ev.kind === 'interim')
  }
  refreshLayout()
}

function applyConfig(cfg: AppConfig): void {
  root.style.fontSize = `${cfg.fontSize}px`
  root.style.backgroundColor = `rgba(0, 0, 0, ${cfg.overlayOpacity})`
  document.body.classList.toggle('no-translation', !cfg.translationEnabled)
}

window.overlayApi.onSubtitle(renderEvent)
window.overlayApi.onClear(() => {
  blocks.splice(0).forEach((b) => b.el.remove())
})
window.overlayApi.onConfig(applyConfig)
window.overlayApi.onDragMode((on) => {
  document.body.classList.toggle('drag-mode', on)
})
