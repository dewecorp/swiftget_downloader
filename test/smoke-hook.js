'use strict'

const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const fsp = require('node:fs/promises')
const crypto = require('node:crypto')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function startServer(payload) {
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/e2e.bin')) {
      const range = req.headers.range
      if (range) {
        const m = /bytes=(\d+)-(\d*)/.exec(range)
        const start = Number(m[1])
        const end = m[2] ? Number(m[2]) : payload.length - 1
        const slice = payload.subarray(start, end + 1)
        res.writeHead(206, {
          'Content-Length': slice.length,
          'Content-Range': `bytes ${start}-${end}/${payload.length}`,
          'Accept-Ranges': 'bytes',
        })
        return res.end(slice)
      }
      res.writeHead(200, { 'Content-Length': payload.length, 'Accept-Ranges': 'bytes' })
      return res.end(payload)
    }
    res.writeHead(404)
    res.end()
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

module.exports = function smokeHook({ app, win, manager }) {
  win.webContents.on('console-message', (_e, level, message) => {
    console.log(`[renderer:${level}] ${message}`)
  })

  win.webContents.on('did-finish-load', async () => {
    try {
      const basic = await win.webContents.executeJavaScript(`({
        hasApi: typeof window.api?.addTask === 'function',
        rows: document.querySelectorAll('.row').length,
        sidebar: document.querySelectorAll('.cat').length,
        videoModal: !!document.getElementById('dlg-video'),
        downloadModal: !!document.getElementById('dlg-download'),
        settingsModal: !!document.getElementById('dlg-settings'),
        bridge: document.getElementById('st-bridge')?.textContent || '',
      })`)
      console.log('SMOKE ' + JSON.stringify(basic))

      const ui = await win.webContents.executeJavaScript(`(() => {
        document.getElementById('tb-settings').click()
        const settingsOpen = !document.getElementById('dlg-settings').classList.contains('hidden')
        const segments = document.getElementById('set-segments').value
        document.getElementById('dlg-settings').classList.add('hidden')
        document.getElementById('tb-add').click()
        const addOpen = !document.getElementById('dlg-add').classList.contains('hidden')
        document.getElementById('dlg-add').classList.add('hidden')
        return { settingsOpen, segments, addOpen }
      })()`)
      console.log('UI ' + JSON.stringify(ui))
      if (!ui.settingsOpen || !ui.addOpen) throw new Error('Dialog tidak terbuka')

      if (process.env.SWIFTGET_E2E === '1') {
        const payload = crypto.randomBytes(4 * 1024 * 1024)
        const dir = path.join(os.tmpdir(), `swiftget-e2e-${Date.now()}`)
        const server = await startServer(payload)
        const url = `http://127.0.0.1:${server.address().port}/e2e.bin`

        const ping = await fetch('http://127.0.0.1:46521/ping')
        if (!ping.ok) throw new Error('bridge ping gagal')

        const add = await win.webContents.executeJavaScript(
          `window.api.addTask({ url: ${JSON.stringify(url)}, dir: ${JSON.stringify(dir)} })`,
        )
        if (!add.ok) throw new Error(`addTask gagal: ${add.error}`)

        const deadline = Date.now() + 60000
        let done = null
        while (Date.now() < deadline) {
          const task = manager.list().find((t) => t.id === add.id)
          if (task && task.status === 'completed') {
            done = task
            break
          }
          if (task && task.status === 'error') throw new Error(`task error: ${task.error}`)
          await sleep(200)
        }
        if (!done) throw new Error('E2E timeout')
        const got = await fsp.readFile(done.filePath)
        const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
        if (sha(got) !== sha(payload)) throw new Error('E2E hash mismatch')
        console.log(`E2E ok ${got.length} bytes, ${done.connections} koneksi -> ${done.filePath}`)
        server.close()
        await fsp.rm(dir, { recursive: true, force: true })
      }

      app.exit(0)
    } catch (err) {
      console.error('SMOKE FAIL', err)
      app.exit(1)
    }
  })
}
