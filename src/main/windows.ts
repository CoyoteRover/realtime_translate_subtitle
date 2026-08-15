import { join } from 'node:path'
import { BrowserWindow, screen } from 'electron'
import type { AppConfig } from '../shared/types'

// electron-vite dev 模式下注入的渲染进程 dev server 地址
const RENDERER_URL = process.env['ELECTRON_RENDERER_URL']

function preloadPath(name: string): string {
  // preload 强制输出为 CJS（沙箱要求），见 electron.vite.config.ts
  return join(import.meta.dirname, `../preload/${name}.cjs`)
}

function loadPage(win: BrowserWindow, page: 'capture' | 'overlay' | 'control'): void {
  if (RENDERER_URL) void win.loadURL(`${RENDERER_URL}/${page}/index.html`)
  else void win.loadFile(join(import.meta.dirname, `../renderer/${page}/index.html`))
}

/** 隐藏的音频采集窗口：必须关闭后台节流，否则隐藏窗口的音频处理会被暂停 */
export function createCaptureWindow(): BrowserWindow {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: preloadPath('capture'),
      // sandbox 必须为 false：沙箱渲染进程的 preload 只有受限 require，
      // 无法加载打包产生的共享 chunk（require('./chunks/xxx.cjs') 会直接抛错），
      // 导致 contextBridge 注入失败、window.xxxApi 为 undefined
      sandbox: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  })
  loadPage(win, 'capture')
  return win
}

/** 字幕浮窗：无边框透明、置顶、鼠标穿透（Windows 透明窗必须 frame:false + transparent:true） */
export function createOverlayWindow(config: AppConfig): BrowserWindow {
  const width = config.overlayBounds?.width ?? 1000
  const height = config.overlayBounds?.height ?? 180
  let x = config.overlayBounds?.x
  let y = config.overlayBounds?.y
  if (x === undefined || y === undefined) {
    // 默认：主屏底部居中
    const area = screen.getPrimaryDisplay().workArea
    x = area.x + Math.round((area.width - width) / 2)
    y = area.y + area.height - height - 80
  }
  const win = new BrowserWindow({
    x,
    y,
    width,
    height,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: preloadPath('overlay'),
      sandbox: false, // 见 createCaptureWindow 注释：沙箱 preload 无法加载共享 chunk
      backgroundThrottling: false
    }
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  // 默认鼠标穿透；forward:true 保留 hover 事件以便拖动模式提示
  win.setIgnoreMouseEvents(true, { forward: true })
  loadPage(win, 'overlay')
  return win
}

/** 控制面板窗口 */
export function createControlWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 460,
    height: 820,
    autoHideMenuBar: true,
    title: '实时字幕翻译',
    webPreferences: {
      preload: preloadPath('control'),
      sandbox: false // 见 createCaptureWindow 注释：沙箱 preload 无法加载共享 chunk
    }
  })
  loadPage(win, 'control')
  return win
}
