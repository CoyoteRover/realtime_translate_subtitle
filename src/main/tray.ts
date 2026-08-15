import { app, Menu, nativeImage, Tray } from 'electron'

// 内嵌 16x16 PNG 托盘图标（蓝底白字幕条），避免打包/运行时路径问题
const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAIUlEQVR4nGNwaPj/nxLMMGoAqgHEgkHshYE3YDQQB8gAAH6V1veCw6Q0AAAAAElFTkSuQmCC'

/** 系统托盘：显示控制面板 / 退出 */
export function createTray(onShowControl: () => void): Tray {
  const tray = new Tray(nativeImage.createFromDataURL(TRAY_ICON_DATA_URL))
  tray.setToolTip('实时字幕翻译')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示控制面板', click: onShowControl },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() }
    ])
  )
  tray.on('click', onShowControl)
  return tray
}
