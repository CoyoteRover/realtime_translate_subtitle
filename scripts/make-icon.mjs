// 生成应用图标：256×256 PNG（圆角靛蓝底 + 白色声纹柱）→ 同时写出 icon.png 与 icon.ico
// 纯 Node 实现（zlib 内置），不依赖任何图像库。用法：node scripts/make-icon.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const S = 256
const BG = [79, 70, 229, 255] // 靛蓝
const FG = [255, 255, 255, 255] // 白

const px = new Uint8Array(S * S * 4)

// 点 (x,y) 是否在圆角矩形 (x0,y0)-(x1,y1)（圆角半径 r）内
function inRoundRect(x, y, x0, y0, x1, y1, r) {
  const cx = Math.min(Math.max(x, x0 + r), x1 - r)
  const cy = Math.min(Math.max(y, y0 + r), y1 - r)
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
}

// 7 根声纹柱：高度对称，中间最高
const BAR_H = [44, 84, 124, 156, 124, 84, 44]
const BAR_W = 16
const GAP = 12
const TOTAL_W = BAR_H.length * BAR_W + (BAR_H.length - 1) * GAP
const X0 = Math.round((S - TOTAL_W) / 2)

for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4
    let c = [0, 0, 0, 0] // 默认全透明（圆角之外）
    if (inRoundRect(x, y, 0, 0, S - 1, S - 1, 52)) c = BG
    // 声纹柱覆盖
    for (let k = 0; k < BAR_H.length; k++) {
      const bx0 = X0 + k * (BAR_W + GAP)
      const h = BAR_H[k]
      const by0 = Math.round((S - h) / 2)
      if (inRoundRect(x, y, bx0, by0, bx0 + BAR_W - 1, by0 + h - 1, BAR_W / 2)) {
        c = FG
        break
      }
    }
    px[i] = c[0]
    px[i + 1] = c[1]
    px[i + 2] = c[2]
    px[i + 3] = c[3]
  }
}

// ---- PNG 编码 ----
const CRC_TABLE = new Int32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLE[n] = c
}
function crc32(buf) {
  let c = -1
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(S, 0) // 宽
ihdr.writeUInt32BE(S, 4) // 高
ihdr[8] = 8 // 位深
ihdr[9] = 6 // RGBA
const raw = Buffer.alloc(S * (1 + S * 4))
for (let y = 0; y < S; y++) {
  const rowStart = y * (1 + S * 4)
  raw[rowStart] = 0 // 每行 filter 字节：无滤波
  Buffer.from(px.buffer, y * S * 4, S * 4).copy(raw, rowStart + 1)
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngChunk('IHDR', ihdr),
  pngChunk('IDAT', deflateSync(raw, { level: 9 })),
  pngChunk('IEND', Buffer.alloc(0))
])

// ---- ICO 封装（Vista+ 支持 ICO 内嵌 PNG）----
const icoHeader = Buffer.from([0, 0, 1, 0, 1, 0])
const icoEntry = Buffer.alloc(16)
icoEntry[0] = 0 // 宽 256 → 记 0
icoEntry[1] = 0 // 高 256 → 记 0
icoEntry.writeUInt16LE(1, 4) // planes
icoEntry.writeUInt16LE(32, 6) // bpp
icoEntry.writeUInt32LE(png.length, 8)
icoEntry.writeUInt32LE(6 + 16, 12) // 数据偏移
const ico = Buffer.concat([icoHeader, icoEntry, png])

mkdirSync('resources', { recursive: true })
writeFileSync('resources/icon.png', png)
writeFileSync('resources/icon.ico', ico)
console.log(`已生成 resources/icon.png (${png.length} B) 与 resources/icon.ico (${ico.length} B)`)
