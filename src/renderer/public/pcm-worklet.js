// PCM 重采样 AudioWorklet（纯 JS，不走 TS 打包管道；经 public 目录原样提供）
// 输入：AudioContext 原始采样率（通常 48kHz）的 Float32 帧（可能多声道）
// 输出：16kHz / 单声道 / Int16 PCM，每 1600 采样（100ms，3200 字节）postMessage 给主线程

const TARGET_SAMPLE_RATE = 16000
const CHUNK_SAMPLES = 1600 // 100ms

class PcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    // sampleRate 是 worklet 全局常量（音频图输入采样率）
    this.ratio = sampleRate / TARGET_SAMPLE_RATE
    this.frac = 0 // 已消费到 pending 的小数位置
    this.pending = [] // 待重采样的单声道 Float32 样本
    this.out = new Int16Array(CHUNK_SAMPLES)
    this.outLen = 0
  }

  process(inputs) {
    const input = inputs[0]
    if (!input || input.length === 0 || !input[0]) return true
    const ch0 = input[0]
    const ch1 = input.length > 1 ? input[1] : null
    // 混音为单声道
    for (let i = 0; i < ch0.length; i++) {
      this.pending.push(ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i])
    }
    // 线性插值抽取到 16kHz
    while (this.frac + this.ratio <= this.pending.length - 1) {
      const i0 = Math.floor(this.frac)
      const t = this.frac - i0
      const a = this.pending[i0]
      const b = this.pending[i0 + 1]
      const v = a + (b - a) * t
      this.out[this.outLen++] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)))
      if (this.outLen === CHUNK_SAMPLES) {
        // 转移 buffer 所有权，避免拷贝
        this.port.postMessage(this.out.buffer, [this.out.buffer])
        this.out = new Int16Array(CHUNK_SAMPLES)
        this.outLen = 0
      }
      this.frac += this.ratio
    }
    // 丢弃已消费样本，保留尾部未消费部分
    const consumed = Math.floor(this.frac)
    if (consumed > 0) {
      this.pending.splice(0, consumed)
      this.frac -= consumed
    }
    return true
  }
}

registerProcessor('pcm-processor', PcmProcessor)
