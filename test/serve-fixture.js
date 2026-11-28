'use strict'

// Server fixture untuk uji install terpasang. Port tetap 47500.
const http = require('node:http')
const crypto = require('node:crypto')

const PORT = Number(process.env.FIXTURE_PORT || 47500)
const payload = crypto.randomBytes(3 * 1024 * 1024)

const server = http.createServer((req, res) => {
  if (!req.url.startsWith('/fixture.bin')) {
    res.writeHead(404)
    return res.end()
  }
  const range = req.headers.range
  if (range) {
    const m = /bytes=(\d+)-(\d*)/.exec(range)
    const start = Number(m[1])
    const end = m[2] ? Math.min(Number(m[2]), payload.length - 1) : payload.length - 1
    const slice = payload.subarray(start, end + 1)
    res.writeHead(206, {
      'Content-Length': slice.length,
      'Content-Range': `bytes ${start}-${end}/${payload.length}`,
      'Accept-Ranges': 'bytes',
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="fixture.bin"',
    })
    return res.end(slice)
  }
  res.writeHead(200, {
    'Content-Length': payload.length,
    'Accept-Ranges': 'bytes',
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': 'attachment; filename="fixture.bin"',
  })
  res.end(payload)
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`fixture siap: http://127.0.0.1:${PORT}/fixture.bin (${payload.length} bytes)`)
})
