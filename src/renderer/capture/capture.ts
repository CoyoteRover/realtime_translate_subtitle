// 采集页（隐藏窗口）：抓 Windows 系统环回音频 → AudioWorklet 重采样为
// 16kHz 单声道 PCM16 → 每 ~100ms 一块经 IPC 上行给主进程

let stream: MediaStream | null = null
let audioCtx: AudioContext | null = null
let sourceNode: MediaStreamAudioSourceNode | null = null
let workletNode: AudioWorkletNode | null = null
let muteGain: GainNode | null = null

async function startCapture(): Promise<void> {
  await stopCapture() // 幂等：先清理旧链路

  // 主进程 setDisplayMediaRequestHandler 会自动指定屏幕源 + 系统混音（loopback），无选择弹窗
  const media = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
  if (media.getAudioTracks().length === 0) {
    media.getTracks().forEach((t) => t.stop())
    throw new Error('未获取到系统音频轨（loopback）')
  }
  // 注意：保留 video track 不消费。
  // 理论上拿到流后可停掉 video 只留 audio，但部分 Windows 环境停掉 video 会导致 loopback
  // 音频中断；此处无法实测验证，以不出错为优先（video 不解码不上屏，开销很小）。
  stream = media

  audioCtx = new AudioContext({ latencyHint: 'interactive' })
  // pcm-worklet.js 是纯 JS，放在 public 目录（dev/build 均在站点根路径）；
  // 本页面位于 /capture/ 下，故用相对上一级的路径
  await audioCtx.audioWorklet.addModule('../pcm-worklet.js')

  sourceNode = audioCtx.createMediaStreamSource(media)
  workletNode = new AudioWorkletNode(audioCtx, 'pcm-processor')
  workletNode.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
    window.captureApi.sendAudio(e.data)
  }
  // Web Audio 只拉取“最终连到 destination”的链路：挂静音 Gain 保证 worklet 持续处理且不外放
  muteGain = audioCtx.createGain()
  muteGain.gain.value = 0
  sourceNode.connect(workletNode)
  workletNode.connect(muteGain)
  muteGain.connect(audioCtx.destination)
}

async function stopCapture(): Promise<void> {
  if (sourceNode) {
    sourceNode.disconnect()
    sourceNode = null
  }
  if (workletNode) {
    workletNode.port.onmessage = null
    workletNode.disconnect()
    workletNode = null
  }
  if (muteGain) {
    muteGain.disconnect()
    muteGain = null
  }
  if (audioCtx) {
    await audioCtx.close().catch(() => undefined)
    audioCtx = null
  }
  if (stream) {
    stream.getTracks().forEach((t) => t.stop())
    stream = null
  }
}

window.captureApi.onControl((cmd) => {
  if (cmd === 'start') {
    startCapture().catch((err) => {
      window.captureApi.reportError(err instanceof Error ? err.message : String(err))
    })
  } else {
    void stopCapture()
  }
})
