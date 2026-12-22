// Draws the POEasy mark (a brass diamond, like a socket, on slate) into PNG files.
// Run: node tools/gen-icons.mjs
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const BG = [0x1e, 0x2a, 0x2f]
const BRASS = [0xe0, 0xbd, 0x76]

function crc32(buf) {
  let c, crc = 0xffffffff
  for (const b of buf) {
    c = (crc ^ b) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
const clamp = (v) => Math.max(0, Math.min(1, v))

function draw(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  const s = size / 2
  const radius = size * 0.18
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const px = x + 0.5 - s, py = y + 0.5 - s
      // rounded-square background coverage
      const qx = Math.abs(px) - (s - radius), qy = Math.abs(py) - (s - radius)
      const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius
      const bgA = clamp(0.5 - outside)
      // diamond ring (L1 distance) and centre gem
      const d = (Math.abs(px) + Math.abs(py)) / Math.SQRT2
      const ringOuter = s * 0.62, ringInner = s * 0.46, gem = s * 0.24
      const ring = clamp(ringOuter - d + 0.5) * clamp(d - ringInner + 0.5)
      const g = clamp(gem - d + 0.5)
      const fg = Math.max(ring, g)
      const i = y * (size * 4 + 1) + 1 + x * 4
      for (let c = 0; c < 3; c++) raw[i + c] = Math.round(BG[c] * (1 - fg) + BRASS[c] * fg)
      raw[i + 3] = Math.round(255 * bgA)
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))
  ])
}

writeFileSync('resources/icon.png', draw(256))
writeFileSync('resources/tray.png', draw(32))
console.log('icons written')
