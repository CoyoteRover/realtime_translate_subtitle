import { contextBridge, ipcRenderer } from 'electron'
import { IpcChannels } from '../shared/ipc'
import type {
  AppConfig,
  ControlApi,
  ModelLists,
  RuntimeState,
  TestConnectionResult
} from '../shared/types'

const api: ControlApi = {
  getConfig: () => ipcRenderer.invoke(IpcChannels.ConfigGet) as Promise<AppConfig>,
  setConfig: (patch) =>
    ipcRenderer.invoke(IpcChannels.ConfigSet, patch) as Promise<AppConfig>,
  testConnection: () =>
    ipcRenderer.invoke(IpcChannels.TestConnection) as Promise<TestConnectionResult>,
  getModelLists: () => ipcRenderer.invoke(IpcChannels.ModelListsGet) as Promise<ModelLists>,
  start: () => ipcRenderer.invoke(IpcChannels.PipelineStart) as Promise<void>,
  stop: () => ipcRenderer.invoke(IpcChannels.PipelineStop) as Promise<void>,
  setDragMode: (on) => {
    ipcRenderer.send(IpcChannels.OverlayDragMode, on)
  },
  onRuntimeState: (cb) => {
    ipcRenderer.on(IpcChannels.RuntimeStateChanged, (_e, state: RuntimeState) => cb(state))
  }
}

contextBridge.exposeInMainWorld('controlApi', api)
