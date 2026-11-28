'use strict'

const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const fsp = require('node:fs/promises')
const crypto = require('node:crypto')
const assert = require('node:assert')
const DownloadManager = require('../src/main/manager')

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')

function makeFiles() {
  const range = crypto.randomBytes(6 * 1024 * 1024)
  const norange = crypto.randomBytes(1 * 1024 * 1024)
  const big = crypto.randomBytes(12 * 1024 * 1024)
  return { range, norange, big }
}

function startServer(files) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const p = url.pathname

    if (p === '/redirect') {
      res.writeHead(302, { Location: '/range.bin' })
      return res.end()
    }
    if (p === '/missing') {
      res.writeHead(404, { 'Content-Type': 'text/plain' })
      return res.end('not found')
    }
    if (p === '/page.html') {
      const html = '<!doctype html><html><body><h1>Halaman</h1></body></html>'
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': html.length })
      return res.end(html)
    }

    let data = null
    let ranges = true
    if (p === '/range.bin') data = files.range
    else if (p === '/norange.bin') {
      data = files.norange
      ranges = false
    } else if (p === '/big.bin') data = files.big
    else {
      res.writeHead(404)
      return res.end()
    }

    const range = ranges ? req.headers.range : null
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range)
      if (m) {
        let start = m[1] === '' ? null : Number(m[1])
        let end = m[2] === '' ? null : Number(m[2])
        if (start == null && end != null) {
          start = data.length - end
          end = data.length - 1
        }
        if (start == null) start = 0
        if (end == null || end > data.length - 1) end = data.length - 1
        if (start > end) {
          res.writeHead(416, { 'Content-Range': `bytes */${data.length}` })
          return res.end()
        }
        const slice = data.subarray(start, end + 1)
        res.writeHead(206, {
          'Content-Length': slice.length,
          'Content-Range': `bytes ${start}-${end}/${data.length}`,
          'Accept-Ranges': 'bytes',
          'Content-Type': 'application/octet-stream',
        })
        return res.end(slice)
      }
    }

    res.writeHead(200, {
      'Content-Length': data.length,
      'Accept-Ranges': ranges ? 'bytes' : 'none',
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="file.bin"',
    })
    res.end(data)
  })

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

function waitFor(manager, predicate, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const check = () => {
      const task = predicate()
      if (task) {
        cleanup()
        resolve(task)
      }
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('Timeout menunggu kondisi'))
    }, timeoutMs)
    const onUpdate = () => check()
    const cleanup = () => {
      clearTimeout(timer)
      manager.off('update', onUpdate)
    }
    manager.on('update', onUpdate)
    check()
  })
}

async function main() {
  const files = makeFiles()
  const server = await startServer(files)
  const base = `http://127.0.0.1:${server.address().port}`
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'swiftget-test-'))

  const manager = new DownloadManager({
    stateFile: path.join(dir, 'state.json'),
    defaultDir: dir,
  })
  await manager.init()
  manager.setSettings({ segments: 4, maxConcurrent: 2, speedLimit: 0 })

  // 1. segmented download
  const id1 = await manager.addTask({ url: `${base}/range.bin`, dir })
  const t1 = await waitFor(manager, () => {
    const t = manager.list().find((x) => x.id === id1)
    return t && (t.status === 'completed' || t.status === 'error') ? t : null
  })
  assert.strictEqual(t1.status, 'completed', `task1 error: ${t1.error}`)
  const got1 = await fsp.readFile(t1.filePath)
  assert.strictEqual(sha(got1), sha(files.range), 'hash segmented mismatch')
  console.log(`ok  segmented download (${got1.length} bytes, ${t1.connections} koneksi)`)

  // 2. redirect
  const id2 = await manager.addTask({ url: `${base}/redirect`, dir })
  const t2 = await waitFor(manager, () => {
    const t = manager.list().find((x) => x.id === id2)
    return t && (t.status === 'completed' || t.status === 'error') ? t : null
  })
  assert.strictEqual(t2.status, 'completed', `task2 error: ${t2.error}`)
  assert.strictEqual(sha(await fsp.readFile(t2.filePath)), sha(files.range), 'hash redirect mismatch')
  console.log('ok  redirect + nama file dari header')

  // 3. server tanpa range
  const id3 = await manager.addTask({ url: `${base}/norange.bin`, dir })
  const t3 = await waitFor(manager, () => {
    const t = manager.list().find((x) => x.id === id3)
    return t && (t.status === 'completed' || t.status === 'error') ? t : null
  })
  assert.strictEqual(t3.status, 'completed', `task3 error: ${t3.error}`)
  assert.strictEqual(sha(await fsp.readFile(t3.filePath)), sha(files.norange), 'hash norange mismatch')
  console.log('ok  fallback server tanpa range')

  // 4. error 404
  const id4 = await manager.addTask({ url: `${base}/missing`, dir })
  const t4 = await waitFor(manager, () => {
    const t = manager.list().find((x) => x.id === id4)
    return t && t.status === 'error' ? t : null
  })
  assert.match(t4.error, /HTTP 404/)
  console.log('ok  error 404 terdeteksi')

  // 4b. URL video dialihkan (bukan unduhan file biasa)
  await assert.rejects(
    manager.addTask({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', dir }),
    (err) => err.code === 'VIDEO_URL',
  )
  console.log('ok  URL video ditolak dari jalur file')

  // 4c. halaman HTML ditolak
  const idHtml = await manager.addTask({ url: `${base}/page.html`, dir })
  const tHtml = await waitFor(manager, () => {
    const t = manager.list().find((x) => x.id === idHtml)
    return t && (t.status === 'error' || t.status === 'completed') ? t : null
  })
  assert.strictEqual(tHtml.status, 'error')
  assert.match(tHtml.error, /halaman web/i)
  console.log('ok  halaman HTML ditolak')

  // 5. pause + resume
  const id5 = await manager.addTask({ url: `${base}/big.bin`, dir })
  await waitFor(manager, () => {
    const t = manager.list().find((x) => x.id === id5)
    return t && t.downloaded > 512 * 1024 ? t : null
  })
  manager.pause(id5)
  await new Promise((r) => setTimeout(r, 600))
  const paused = manager.list().find((x) => x.id === id5)
  assert.strictEqual(paused.status, 'paused', 'status harus paused')
  assert.ok(paused.downloaded > 0, 'harus ada progres sebelum pause')
  manager.resume(id5)
  const t5 = await waitFor(manager, () => {
    const t = manager.list().find((x) => x.id === id5)
    return t && (t.status === 'completed' || t.status === 'error') ? t : null
  })
  assert.strictEqual(t5.status, 'completed', `task5 error: ${t5.error}`)
  assert.strictEqual(sha(await fsp.readFile(t5.filePath)), sha(files.big), 'hash resume mismatch')
  console.log('ok  pause + resume')

  // 6. speed limit
  manager.setSettings({ speedLimit: 2 * 1024 * 1024, segments: 2 })
  const id6 = await manager.addTask({ url: `${base}/range.bin`, dir, filename: 'limited.bin' })
  const started = Date.now()
  const t6 = await waitFor(manager, () => {
    const t = manager.list().find((x) => x.id === id6)
    return t && (t.status === 'completed' || t.status === 'error') ? t : null
  })
  const elapsed = (Date.now() - started) / 1000
  assert.strictEqual(t6.status, 'completed', `task6 error: ${t6.error}`)
  assert.ok(elapsed >= 1.8, `speed limit tidak jalan (${elapsed.toFixed(2)}s)`)
  console.log(`ok  speed limit (6MB @ 2MB/s = ${elapsed.toFixed(2)}s)`)

  // 7. queue maxConcurrent
  manager.setSettings({ speedLimit: 0, maxConcurrent: 1 })
  const before = manager.list().length
  const ids = await Promise.all([
    manager.addTask({ url: `${base}/norange.bin`, dir, filename: 'q1.bin' }),
    manager.addTask({ url: `${base}/norange.bin`, dir, filename: 'q2.bin' }),
  ])
  await waitFor(manager, () => {
    const list = manager.list()
    return ids.every((id) => list.find((x) => x.id === id)?.status === 'completed') ? list : null
  })
  assert.strictEqual(manager.list().length, before + 2)
  console.log('ok  antrean berjalan')

  manager.dispose()
  server.close()
  await fsp.rm(dir, { recursive: true, force: true })
  console.log('\nsemua test lulus')
  process.exit(0)
}

main().catch((err) => {
  console.error('TEST GAGAL:', err)
  process.exit(1)
})
