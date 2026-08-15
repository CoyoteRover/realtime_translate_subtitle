import { app, BrowserWindow, desktopCapturer, ipcMain, session } from 'electron'
import { IpcChannels } from '../shared/ipc'
import type { AppConfig, ModelLists, TestConnectionResult } from '../shared/types'
import { ConfigStore } from './config'
import { fetchModelLists } from './models'
import { QwenMtTranslator } from './mt/qwenMt'
import { Pipeline } from './pipeline'
import { createTray } from './tray'
import { createCaptureWindow, createControlWindow, createOverlayWindow } from './windows'

// 统一应用名：让 dev 与打包后的 exe 共用同一份配置目录（userData）
app.setName('voice-subtitle')

// 单实例锁：第二个实例直接退出
if (!app.requestSingleInstanceLock()) {
  app.quit()
}

let controlWin: BrowserWindow | null = null
let overlayWin: BrowserWindow | null = null
let captureWin: BrowserWindow | null = null
let isQuitting = false

const config = new ConfigStore()

const pipeline = new Pipeline({
  config,
  sendSubtitle: (ev) => overlayWin?.webContents.send(IpcChannels.SubtitleEvent, ev),
  clearSubtitle: () => overlayWin?.webContents.send(IpcChannels.SubtitleClear),
  setState: (state) => controlWin?.webContents.send(IpcChannels.RuntimeStateChanged, state),
  controlCapture: (cmd) => captureWin?.webContents.send(IpcChannels.CaptureControl, cmd)
})

/** 配置变更广播给控制面板与浮窗（字号/透明度等即时生效） */
function broadcastConfig(cfg: AppConfig): void {
  controlWin?.webContents.send(IpcChannels.ConfigChanged, cfg)
  overlayWin?.webContents.send(IpcChannels.ConfigChanged, cfg)
}

function showControl(): void {
  controlWin?.show()
  controlWin?.focus()
}

void app.whenReady().then(() => {
  // 系统环回音频：截获渲染进程的 getDisplayMedia 请求，直接指定第一个屏幕源 + 系统混音
  // （audio: 'loopback'，Electron ≥ 30），免去屏幕选择弹窗
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    desktopCapturer
      .getSources({ types: ['screen'] })
      .then((sources) => callback({ video: sources[0], audio: 'loopback' }))
      .catch(() => callback({}))
  })

  captureWin = createCaptureWindow()
  overlayWin = createOverlayWindow(config.getAll())
  controlWin = createControlWindow()

  // 浮窗拖动（拖动模式下由 OS 移动窗口）→ 位置持久化到配置（防抖）
  let moveTimer: NodeJS.Timeout | null = null
  overlayWin.on('moved', () => {
    if (moveTimer) clearTimeout(moveTimer)
    moveTimer = setTimeout(() => {
      if (overlayWin && !overlayWin.isDestroyed()) {
        config.set({ overlayBounds: overlayWin.getBounds() })
      }
    }, 400)
  })

  // 控制面板关闭时隐藏到托盘，不退出应用
  controlWin.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault()
      controlWin?.hide()
    }
  })

  // 页面加载完成后推送当前配置与运行状态（渲染进程不主动拉取）
  overlayWin.webContents.on('did-finish-load', () => {
    overlayWin?.webContents.send(IpcChannels.ConfigChanged, config.getAll())
  })
  controlWin.webContents.on('did-finish-load', () => {
    controlWin?.webContents.send(IpcChannels.ConfigChanged, config.getAll())
    controlWin?.webContents.send(IpcChannels.RuntimeStateChanged, pipeline.getState())
  })

  createTray(showControl)
  registerIpc()

  app.on('second-instance', showControl)
})

function registerIpc(): void {
  ipcMain.handle(IpcChannels.ConfigGet, () => config.getAll())

  ipcMain.handle(IpcChannels.ConfigSet, (_e, patch: Partial<AppConfig>) => {
    const prev = config.getAll()
    const next = config.set(patch)
    broadcastConfig(next)
    pipeline.onConfigChanged(next, prev)
    return next
  })

  // 测试连接成功后缓存可用模型列表，供控制面板下拉框随时拉取
  let modelListsCache: ModelLists = { asr: [], lt: [], mt: [] }

  // 测试连接：调一次 qwen-mt 翻译 "hello" 验证 API Key 可用（15 秒超时）；
  // 成功后顺带拉取可用模型列表（拉取失败不影响测试结果本身）
  ipcMain.handle(IpcChannels.TestConnection, async (): Promise<TestConnectionResult> => {
    console.log('[test-connection] 开始测试')
    try {
      const cfg = config.getAll()
      if (!cfg.apiKey) return { ok: false, message: '请先填写 API Key' }
      const result = await new QwenMtTranslator(cfg.apiKey, cfg.mtModel, 15_000).translate(
        'hello',
        'auto',
        'Chinese'
      )
      console.log('[test-connection] 成功:', result)
      let models: ModelLists | undefined
      try {
        modelListsCache = await fetchModelLists(cfg.apiKey)
        models = modelListsCache
        console.log(
          `[test-connection] 模型列表：ASR ${models.asr.length} 个，MT ${models.mt.length} 个`
        )
      } catch (err) {
        console.warn('[test-connection] 模型列表获取失败（不影响连接测试结果）:', err)
      }
      return { ok: true, message: `连接成功：hello → ${result}`, models }
    } catch (err) {
      // 兜底捕获：保证 invoke 一定有响应，渲染进程不会永远等待
      console.error('[test-connection] 失败:', err)
      return { ok: false, message: `连接失败: ${err instanceof Error ? err.message : String(err)}` }
    }
  })

  // 控制面板拉取缓存的模型列表（未成功测试过则为空列表）
  ipcMain.handle(IpcChannels.ModelListsGet, (): ModelLists => modelListsCache)

  ipcMain.handle(IpcChannels.PipelineStart, () => pipeline.start())
  ipcMain.handle(IpcChannels.PipelineStop, () => pipeline.stop())

  ipcMain.on(IpcChannels.CaptureAudio, (_e, chunk: Uint8Array) => pipeline.onAudioChunk(chunk))
  ipcMain.on(IpcChannels.CaptureError, (_e, message: string) => pipeline.onCaptureError(message))

  // 拖动模式：关闭/恢复浮窗鼠标穿透，并通知浮窗显示拖动把手
  ipcMain.on(IpcChannels.OverlayDragMode, (_e, on: boolean) => {
    if (!overlayWin || overlayWin.isDestroyed()) return
    if (on) overlayWin.setIgnoreMouseEvents(false)
    else overlayWin.setIgnoreMouseEvents(true, { forward: true })
    overlayWin.webContents.send(IpcChannels.OverlayDragMode, on)
  })
}

app.on('before-quit', () => {
  isQuitting = true
})

// 托盘常驻：所有窗口关闭时不退出（退出走托盘菜单）
app.on('window-all-closed', () => {
  /* intentionally empty */
})
