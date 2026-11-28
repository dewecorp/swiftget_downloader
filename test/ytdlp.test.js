'use strict'

const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const fsp = require('node:fs/promises')
const crypto = require('node:crypto')
const assert = require('node:assert')
const YtDlp = require('../src/main/ytdlp')
const { resolveFfmpeg } = require('../src/main/ffmpeg')

const payload = crypto.randomBytes(2 * 1024 * 1024)

function startServer() {
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/clip.mp4')) {
      res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Content-Length': payload.length,
        'Accept-Ranges': 'bytes',
      })
      return res.end(payload)
    }
    res.writeHead(404)
    res.end()
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

async function main() {
  const ffmpeg = resolveFfmpeg()
  assert.ok(ffmpeg, 'ffmpeg bawaan harus tersedia')
  console.log(`ok  ffmpeg bawaan: ${ffmpeg}`)

  const server = await startServer()
  const url = `http://127.0.0.1:${server.address().port}/clip.mp4`
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'swiftget-ytdlp-'))
  const yt = new YtDlp({ binDir: path.join(root, 'bin'), ffmpegPath: ffmpeg })

  let lastPct = -1
  const bin = await yt.ensure((got, total) => {
    if (total) lastPct = Math.round((got / total) * 100)
  })
  assert.ok(await yt.isInstalled(), 'yt-dlp harus terpasang')
  console.log(`ok  yt-dlp terpasang (${bin}, progres terakhir ${lastPct}%)`)

  const info = await yt.probe(url)
  assert.ok(info.formats.length > 0, 'harus ada minimal satu format')
  console.log(`ok  probe (${info.formats.length} format, judul: ${info.title || '-'})`)

  const outDir = path.join(root, 'out')
  await fsp.mkdir(outDir, { recursive: true })
  let progressSeen = false
  const handle = yt.download(url, info.formats[0].id, outDir, (p) => {
    if (p.percent >= 0) progressSeen = true
  })
  const out = await handle.done
  assert.ok(out, 'path hasil unduhan harus terisi')
  const st = await fsp.stat(out)
  assert.strictEqual(st.size, payload.length, 'ukuran file hasil harus sama')
  console.log(`ok  unduh video (${st.size} bytes, progres: ${progressSeen})`)

  // format tidak valid -> error jelas
  const bad = yt.download(url, 'format-yang-tidak-ada', outDir, () => {})
  await assert.rejects(bad.done, /format|Format|ERROR|not available|Requested/i)
  console.log('ok  format invalid menghasilkan error')

  server.close()
  await fsp.rm(root, { recursive: true, force: true })
  console.log('\nsemua test yt-dlp lulus')
}

main().catch((err) => {
  console.error('TEST YT-DLP GAGAL:', err)
  process.exit(1)
})
