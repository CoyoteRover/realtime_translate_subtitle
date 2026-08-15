import { contextBridge, ipcRenderer } from 'electron'
import { IpcChannels } from '../shared/ipc'
import type { CaptureApi } from '../shared/types'

const api: CaptureApi = {
  onControl: (cb) => {
    ipcRenderer.on(IpcChannels.CaptureControl, (_e, cmd: 'start' | 'stop') => cb(cmd))
  },
  sendAudio: (chunk) => {
    ipcRenderer.send(IpcChannels.CaptureAudio, chunk)
  },
  reportError: (message) => {
    ipcRenderer.send(IpcChannels.CaptureError, message)
  }
}

contextBridge.exposeInMainWorld('captureApi', api)
