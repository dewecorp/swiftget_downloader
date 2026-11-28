'use strict'

// Generate build/icon.png (256x256) + build/icon.ico multi-size tanpa dependency gambar.
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')

const SIZES = [16, 24, 32, 48, 64, 128, 256]
const SS = 3 // supersample
const OUT = path.join(__dirname, '..', 'build')

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([len, body, crc])
}

function encodePNG(width, height, rgba) {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function insideRoundedRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false
  const cx = Math.min(Math.max(x, x0 + r), x1 - r)
  const cy = Math.min(Math.max(y, y0 + r), y1 - r)
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
}

function inRect(x, y, x0, y0, x1, y1) {
  return x >= x0 && x <= x1 && y >= y0 && y <= y1
}

// Arrow geometry in 256-unit space; scale to target size.
function inArrow(x, y) {
  if (inRect(x, y, 108, 62, 148, 140)) return true // shaft
  if (y >= 132 && y <= 196) {
    const t = (y - 132) / 64
    const half = 44 * (1 - t)
    if (Math.abs(x - 128) <= half) return true
  }
  if (insideRoundedRect(x, y, 78, 206, 178, 224, 9)) return true // baseline
  return false
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

function render(size) {
  const big = size * SS
  const acc = new Float32Array(size * size * 4) // r,g,b,a
  const scale = 256 / size

  for (let by = 0; by < big; by++) {
    for (let bx = 0; bx < big; bx++) {
      const sx = ((bx + 0.5) / SS) * scale
      const sy = ((by + 0.5) / SS) * scale
      const inside = insideRoundedRect(sx, sy, 8, 8, 248, 248, 52)
      if (!inside) continue

      const t = (sx + sy) / 512
      const bg = [
        Math.round(lerp(0x3b, 0x22, t)),
        Math.round(lerp(0x82, 0xc5, t)),
        Math.round(lerp(0xf6, 0x5e, t)),
      ]
      const shape = inArrow(sx, sy)
      const col = shape ? [255, 255, 255] : bg

      const px = Math.floor(bx / SS)
      const py = Math.floor(by / SS)
      const i = (py * size + px) * 4
      acc[i] += col[0]
      acc[i + 1] += col[1]
      acc[i + 2] += col[2]
      acc[i + 3] += 1
    }
  }

  const rgba = Buffer.alloc(size * size * 4)
  const samples = SS * SS
  for (let i = 0; i < size * size; i++) {
    const a = acc[i * 4 + 3]
    const o = i * 4
    if (a === 0) continue
    rgba[o] = Math.round(acc[o] / a)
    rgba[o + 1] = Math.round(acc[o + 1] / a)
    rgba[o + 2] = Math.round(acc[o + 2] / a)
    rgba[o + 3] = Math.round((a / samples) * 255)
  }
  return rgba
}

function icoFromPNGs(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)
  let offset = 6 + entries.length * 16
  const dir = []
  for (const { size, png } of entries) {
    const entry = Buffer.alloc(16)
    entry[0] = size >= 256 ? 0 : size
    entry[1] = size >= 256 ? 0 : size
    entry[2] = 0
    entry[3] = 0
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(png.length, 8)
    entry.writeUInt32LE(offset, 12)
    offset += png.length
    dir.push(entry)
  }
  return Buffer.concat([header, ...dir, ...entries.map((e) => e.png)])
}

fs.mkdirSync(OUT, { recursive: true })
const entries = SIZES.map((size) => ({ size, png: encodePNG(size, size, render(size)) }))
const png256 = entries.find((e) => e.size === 256).png
const ico = icoFromPNGs(entries)
fs.writeFileSync(path.join(OUT, 'icon.png'), png256)
fs.writeFileSync(path.join(OUT, 'icon.ico'), ico)
console.log(`icon.png ${png256.length} bytes, icon.ico ${ico.length} bytes (${SIZES.join(', ')})`)
