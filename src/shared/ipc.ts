// 所有 IPC 通道名的单一维护点
export const IpcChannels = {
  // 控制面板 → 主进程（invoke/handle）
  ConfigGet: 'config:get',
  ConfigSet: 'config:set',
  TestConnection: 'app:test-connection',
  ModelListsGet: 'models:get',
  PipelineStart: 'pipeline:start',
  PipelineStop: 'pipeline:stop',

  // 主进程 → 渲染进程（send）
  ConfigChanged: 'config:changed',
  RuntimeStateChanged: 'runtime:state-changed',
  SubtitleEvent: 'subtitle:event',
  SubtitleClear: 'subtitle:clear',

  // 采集进程
  CaptureControl: 'capture:control', // 主进程 → capture：'start' | 'stop'
  CaptureAudio: 'capture:audio', // capture → 主进程：PCM16 ArrayBuffer
  CaptureError: 'capture:error', // capture → 主进程：错误文本

  // 浮窗拖动模式（control → 主进程 → overlay 复用同一通道名）
  OverlayDragMode: 'overlay:drag-mode'
} as const

export type IpcChannel = (typeof IpcChannels)[keyof typeof IpcChannels]
