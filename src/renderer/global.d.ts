import type { CaptureApi, ControlApi, OverlayApi } from '../shared/types'

// 三个页面各自只注入对应的 API（其余为 undefined，页面只访问自己的）
declare global {
  interface Window {
    captureApi: CaptureApi
    overlayApi: OverlayApi
    controlApi: ControlApi
  }
}

export {}
