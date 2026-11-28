'use strict'

const fs = require('node:fs')

// Path ffmpeg bawaan (ffmpeg-static). Saat dipaket, binary di-unpack dari asar.
function resolveFfmpeg() {
  try {
    let p = require('ffmpeg-static')
    if (!p) return null
    if (typeof p !== 'string') return null
    if (p.includes('app.asar')) p = p.replace('app.asar', 'app.asar.unpacked')
    return fs.existsSync(p) ? p : null
  } catch {
    return null
  }
}

module.exports = { resolveFfmpeg }
