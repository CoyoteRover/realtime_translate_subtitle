import { contextBridge, ipcRenderer } from 'electron'
import { IpcChannels } from '../shared/ipc'
import type { AppConfig, OverlayApi, SubtitleEvent } from '../shared/types'

const api: OverlayApi = {
  onSubtitle: (cb) => {
    ipcRenderer.on(IpcChannels.SubtitleEvent, (_e, ev: SubtitleEvent) => cb(ev))
  },
  onClear: (cb) => {
    ipcRenderer.on(IpcChannels.SubtitleClear, () => cb())
  },
  onConfig: (cb) => {
    ipcRenderer.on(IpcChannels.ConfigChanged, (_e, cfg: AppConfig) => cb(cfg))
  },
  onDragMode: (cb) => {
    ipcRenderer.on(IpcChannels.OverlayDragMode, (_e, on: boolean) => cb(on))
  }
}

contextBridge.exposeInMainWorld('overlayApi', api)
