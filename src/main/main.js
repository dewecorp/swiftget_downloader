'use strict'

const { app, BrowserWindow, ipcMain, shell, dialog, clipboard, Menu, Tray, nativeImage } = require('electron')
const path = require('node:path')
const fsp = require('node:fs/promises')
const os = require('node:os')
const { randomUUID } = require('node:crypto')
const DownloadManager = require('./manager')
const YtDlp = require('./ytdlp')
const { startBridge } = require('./bridge')
const { isVideoUrl } = require('./video-url')
const { resolveFfmpeg } = require('./ffmpeg')
const { SegmentedDownload } = require('./segmented')
const { resolveDir, categoryFor } = require('./categories')

const ffmpegPath = resolveFfmpeg()

let pendingProtocolUrl = null
function extractUrlFromArgv(argv) {
  for (const a of argv || []) {
    if (typeof a !== 'string') continue
    if (a.startsWith('swiftget://')) {
      try {
        const u = new URL(a)
        const target = u.searchParams.get('url')
        if (target) return target
      } catch {
        /* ignore */
      }
    }
  }
  return null
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    const u = extractUrlFromArgv(argv)
    if (u) {
      pendingProtocolUrl = u
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
        win.webContents.send('video:open', u)
      }
    } else if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
  })
}

try { app.setAsDefaultProtocolClient('swiftget') } catch { /* ignore */ }
try { os.setPriority(process.pid, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* ignore */ }
app.commandLine.appendSwitch('disable-gpu')
app.commandLine.appendSwitch('disable-software-rasterizer')

let win = null
let tray = null
let manager = null
let bridge = null
let clipTimer = null
let lastClipboard = ''
let quitting = false
const pendingPrompts = new Map()
let updateInfo = null
let updateDownloadPath = null

async function checkForUpdates(manual = false) {
  if (!manager || !manager.settings.autoUpdateCheck && !manual) return
  try {
    let latest = null
    let url = 'https://github.com/dewecorp/swiftget_downloader/releases/latest'
    let notes = ''
    let assetUrl = null
    let releaseData = null
    // try releases API
    try {
      const res = await fetch('https://api.github.com/repos/dewecorp/swiftget_downloader/releases/latest', {
        headers: { 'Accept': 'application/vnd.github+json', 'User-Agent': 'SwiftGet' },
      })
      if (res.ok) {
        const data = await res.json()
        releaseData = data
        latest = String(data.tag_name || '').replace(/^v/i, '').trim()
        if (data.html_url) url = data.html_url
        notes = data.body || ''
        if (Array.isArray(data.assets)) {
          const asset = data.assets.find((a) => /SwiftGet-Setup-.*\.exe$/i.test(a.name || ''))
          if (asset) assetUrl = asset.browser_download_url
        }
      }
    } catch {
      /* fallback */
    }
    if (!latest) {
      const res = await fetch('https://raw.githubusercontent.com/dewecorp/swiftget_downloader/master/package.json', {
        headers: { 'User-Agent': 'SwiftGet' },
      })
      if (res.ok) {
        const data = await res.json()
        latest = String(data.version || '').trim()
      }
    }
    if (!latest) throw new Error('Tidak dapat memeriksa pembaruan')
    const current = app.getVersion()
    updateInfo = { version: latest, url, notes, assetUrl }
    if (compareVersions(latest, current) > 0) {
      if (win && !win.isDestroyed()) win.webContents.send('update:available', { version: latest, url, notes, assetUrl })
    } else if (manual) {
      if (win && !win.isDestroyed()) win.webContents.send('update:none', { version: current })
    }
  } catch (err) {
    if (manual && win && !win.isDestroyed()) win.webContents.send('update:error', { message: err.message })
  }
}

function compareVersions(a, b) {
  const pa = String(a).split('.').map((x) => parseInt(x, 10) || 0)
  const pb = String(b).split('.').map((x) => parseInt(x, 10) || 0)
  const n = Math.max(pa.length, pb.length)
  for (let i = 0; i < n; i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x > y) return 1
    if (x < y) return -1
  }
  return 0
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 820,
    minHeight: 520,
    backgroundColor: '#0a0e17',
    title: 'SwiftGet',
    icon: trayIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'))
  win.on('close', (e) => {
    if (!quitting && manager && manager.settings.closeToTray && manager.settings.trayIcon) {
      e.preventDefault()
      win.hide()
    }
  })
  win.on('closed', () => {
    win = null
  })

  if (process.argv.includes('--smoke')) {
    win.webContents.on('did-finish-load', async () => {
      try {
        const result = await win.webContents.executeJavaScript(
          `({
            hasApi: typeof window.api?.addTask === 'function',
            hasToolbar: !!document.getElementById('tb-add'),
            hasSettings: !!document.getElementById('dlg-settings'),
            rows: document.querySelectorAll('.row').length,
            bridge: document.getElementById('st-bridge')?.textContent || '',
          })`,
        )
        console.log('SMOKE ' + JSON.stringify(result))
        app.exit(result.hasApi && result.hasToolbar && result.hasSettings ? 0 : 1)
      } catch (err) {
        console.error('SMOKE FAIL', err)
        app.exit(1)
      }
    })
  }

  if (process.env.SWIFTGET_SMOKE === '1') {
    require('../../test/smoke-hook')({ app, win, manager })
  }
}

function extensionDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'extension')
    : path.join(__dirname, '..', '..', 'extension')
}

function trayIconPath() {
  if (app.isPackaged) return path.join(process.resourcesPath, 'icon.ico')
  return path.join(__dirname, '..', '..', 'build', 'icon.ico')
}

function createTray() {
  let img = nativeImage.createFromPath(trayIconPath())
  if (img.isEmpty()) {
    try {
      img = nativeImage.createFromPath(process.execPath)
    } catch {
      /* ignore */
    }
  }
  if (img.isEmpty()) {
    // fallback: buat ikon 16x16 biru sederhana
    img = nativeImage.createFromBuffer(Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAJUlEQVR42mNkYPhfz0AEYBxVSF+FjIyMDAwMDAz///9nGFVIX4UAmPUJ/1k0K0sAAAAASUVORK5CYII=',
      'base64',
    ))
  }
  tray = new Tray(img)
  if (process.platform === 'win32') {
    try { tray.setIgnoreDoubleClickEvents(false) } catch { /* ignore */ }
  }
  tray.setToolTip('SwiftGet')
  const menu = Menu.buildFromTemplate([
    { label: 'Tampilkan', click: () => { if (win) { win.show(); win.focus() } } },
    { label: 'Sembunyikan', click: () => { if (win) win.hide() } },
    { type: 'separator' },
    { label: 'Jeda semua', click: () => manager && manager.pauseAll() },
    { label: 'Lanjutkan semua', click: () => manager && manager.resumeAll() },
    { type: 'separator' },
    { label: 'Keluar', click: () => { quitting = true; app.quit() } },
  ])
  tray.setContextMenu(menu)
  tray.on('click', () => {
    if (!win) return
    if (win.isVisible()) win.focus()
    else win.show()
  })
}

function updateTaskbarProgress(tasks) {
  try {
    const active = tasks.filter((t) => t.status === 'downloading' && t.totalSize)
    if (!active.length) {
      win.setProgressBar(-1)
      return
    }
    const total = active.reduce((a, t) => a + (t.totalSize || 0), 0)
    const done = active.reduce((a, t) => a + (t.downloaded || 0), 0)
    const frac = total > 0 ? Math.min(1, done / total) : 0
    win.setProgressBar(frac)
  } catch {
    /* ignore */
  }
}

function applyLaunchAtLogin(enabled) {
  try {
    app.setLoginItemSettings({ openAtLogin: !!enabled, path: process.execPath })
  } catch {
    /* tidak didukung */
  }
}

function updateClipboardWatcher() {
  if (clipTimer) {
    clearInterval(clipTimer)
    clipTimer = null
  }
  if (!manager || !manager.settings.clipboardWatch) return
  try {
    lastClipboard = clipboard.readText().trim()
  } catch {
    lastClipboard = ''
  }
  clipTimer = setInterval(() => {
    let text = ''
    try {
      text = clipboard.readText().trim()
    } catch {
      return
    }
    if (!text || text === lastClipboard) return
    lastClipboard = text
    if (/^https?:\/\/\S+$/i.test(text) && win && !win.isDestroyed()) {
      win.webContents.send('clipboard:url', text)
    }
  }, 1500)
  if (clipTimer.unref) clipTimer.unref()
}

async function showWindow() {
  if (!win || win.isDestroyed()) {
    createWindow()
    await new Promise((r) => setTimeout(r, 300))
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

async function bridgeAdd(payload) {
  const url = String(payload.url || '').trim()
  if (!url) throw new Error('URL kosong')

  // Deteksi video: host dikenal ATAU yt-dlp bisa mengekstrak.
  let isVideo = isVideoUrl(url)
  let info = null
  try {
    info = await SegmentedDownload.probe(url, {})
  } catch {
    /* ignore */
  }
  const ct = String((info && info.contentType) || '').toLowerCase()
  if (!isVideo && (ct.startsWith('video/') || ct.includes('mpegurl') || ct.includes('dash+xml'))) {
    isVideo = true
  }
  // Jika HTML atau tidak ada content-type, coba yt-dlp (platform video lain).
  if (!isVideo && (ct.includes('text/html') || !ct)) {
    try {
      const vinfo = await manager.ytdlp.probe(url)
      if (vinfo && Array.isArray(vinfo.formats) && vinfo.formats.length) isVideo = true
    } catch {
      /* bukan video yang bisa di-handle yt-dlp */
    }
  }

  if (isVideo) {
    await showWindow()
    if (win && !win.isDestroyed()) win.webContents.send('video:open', url)
    return null
  }

  // Tolak halaman HTML tanpa Content-Disposition.
  if (ct.includes('text/html')) {
    throw new Error('Halaman HTML, bukan file unduhan')
  }

  const filename = payload.filename || (info ? info.name : undefined)
  const size = info ? info.totalSize : null
  const contentType = info ? info.contentType : ''
  const category = categoryFor(filename || url)
  const suggestedDir =
    (manager.settings.categories && (manager.settings.categories[category] || manager.settings.categories.all)) ||
    manager.settings.defaultDir ||
    app.getPath('downloads')

  const id = randomUUID()
  const decision = await new Promise((resolve) => {
    pendingPrompts.set(id, resolve)
    if (win && !win.isDestroyed()) {
      win.webContents.send('download:prompt', {
        id,
        url,
        filename,
        size,
        contentType,
        category,
        suggestedDir,
      })
    }
    setTimeout(() => {
      if (pendingPrompts.has(id)) {
        pendingPrompts.delete(id)
        resolve(null)
      }
    }, 180000)
  })

  if (!decision) {
    return null
  }
  const dir = decision.dir || suggestedDir
  const start = decision.start !== false
  const scheduledAt = decision.scheduledAt || null
  if (isVideoUrl(url)) {
    return manager.addVideoTask({
      url,
      formatId: decision.formatId || manager.settings.videoFormat,
      dir,
      title: decision.filename || filename,
      start,
      scheduledAt,
    })
  }
  return manager.addTask({ url, filename: decision.filename || filename, dir, start, scheduledAt })
}

app.whenReady().then(async () => {
  app.setAppUserModelId('com.swiftget.app')
  manager = new DownloadManager({
    stateFile: path.join(app.getPath('userData'), 'state.json'),
    defaultDir: app.getPath('downloads'),
    ytdlp: new YtDlp({ binDir: path.join(app.getPath('userData'), 'bin'), ffmpegPath }),
  })
  await manager.init()
  const protoUrl = extractUrlFromArgv(process.argv) || pendingProtocolUrl
  if (protoUrl) pendingProtocolUrl = protoUrl
  applyLaunchAtLogin(manager.settings.launchAtLogin)
  updateClipboardWatcher()

  if (manager.settings.bridgeEnabled) {
    try {
      bridge = await startBridge({ onAdd: bridgeAdd })
    } catch (err) {
      console.error('Bridge ekstensi gagal aktif:', err.message)
      bridge = null
    }
  }

  manager.on('update', (tasks) => {
    if (win && !win.isDestroyed()) win.webContents.send('tasks:update', tasks)
    if (win && !win.isDestroyed()) updateTaskbarProgress(tasks)
  })

  ipcMain.handle('app:init', async () => ({
    tasks: manager.list(),
    settings: manager.getSettings(),
    defaultDir: manager.settings.defaultDir || app.getPath('downloads'),
    version: app.getVersion(),
    bridge: bridge ? { active: true, port: bridge.port } : { active: false, port: null },
    ytdlp: { installed: await manager.ytdlp.isInstalled(), path: manager.ytdlp.binPath },
    ffmpeg: !!ffmpegPath,
    ffmpegPath,
    extensionPath: extensionDir(),
  }))

  ipcMain.handle('tasks:add', async (_e, payload) => {
    try {
      const id = await manager.addTask(payload || {})
      return { ok: true, id }
    } catch (err) {
      return { ok: false, error: err.message, code: err.code || null }
    }
  })

  ipcMain.handle('tasks:pause', (_e, id) => {
    manager.pause(id)
    return { ok: true }
  })

  ipcMain.handle('tasks:resume', (_e, id) => {
    manager.resume(id)
    return { ok: true }
  })

  ipcMain.handle('tasks:pause-all', () => {
    manager.pauseAll()
    return { ok: true }
  })

  ipcMain.handle('tasks:resume-all', () => {
    manager.resumeAll()
    return { ok: true }
  })

  ipcMain.handle('tasks:cancel', async (_e, id) => {
    await manager.cancel(id)
    return { ok: true }
  })

  ipcMain.handle('tasks:remove', async (_e, id) => {
    await manager.remove(id)
    return { ok: true }
  })

  ipcMain.handle('tasks:clear-completed', async () => {
    await manager.clearCompleted()
    return { ok: true }
  })

  ipcMain.handle('tasks:reveal', (_e, id) => {
    const task = manager.tasks.get(id)
    if (!task) return { ok: false }
    if (task.filePath && task.status === 'completed') shell.showItemInFolder(task.filePath)
    else shell.openPath(task.dir)
    return { ok: true }
  })

  ipcMain.handle('tasks:open', async (_e, id) => {
    const task = manager.tasks.get(id)
    if (!task || !task.filePath || task.status !== 'completed') return { ok: false }
    const err = await shell.openPath(task.filePath)
    return err ? { ok: false, error: err } : { ok: true }
  })

  ipcMain.handle('video:probe', async (_e, url) => {
    try {
      if (!url) throw new Error('URL wajib diisi')
      await manager.ytdlp.ensure()
      const info = await manager.ytdlp.probe(url)
      return { ok: true, info }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('video:add', async (_e, payload) => {
    try {
      const id = await manager.addVideoTask(payload || {})
      return { ok: true, id }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('video:update', async () => {
    try {
      const bin = await manager.ytdlp.update((got, total) => {
        if (win && !win.isDestroyed()) win.webContents.send('video:update-progress', { got, total })
      })
      return { ok: true, path: bin }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('video:status', async () => ({
    installed: await manager.ytdlp.isInstalled(),
    path: manager.ytdlp.binPath,
    version: await manager.ytdlp.version(),
    ffmpeg: !!ffmpegPath,
    ffmpegPath,
  }))

  ipcMain.handle('download:confirm', (_e, decision) => {
    const resolve = pendingPrompts.get(decision && decision.id)
    if (resolve) {
      pendingPrompts.delete(decision.id)
      resolve(decision)
    }
    return { ok: true }
  })

  ipcMain.handle('download:cancel', (_e, id) => {
    const resolve = pendingPrompts.get(id)
    if (resolve) {
      pendingPrompts.delete(id)
      resolve(null)
    }
    return { ok: true }
  })

  ipcMain.handle('tasks:menu', (_e, id) => {
    const task = manager.tasks.get(id)
    if (!task) return { ok: false }
    const template = [
      { label: 'Buka file', enabled: task.status === 'completed', click: async () => { const err = await shell.openPath(task.filePath); if (err) shell.openPath(task.dir) } },
      { label: 'Buka folder', click: () => { if (task.filePath && task.status === 'completed') shell.showItemInFolder(task.filePath); else shell.openPath(task.dir) } },
      { type: 'separator' },
      { label: 'Jeda', enabled: task.status === 'downloading' || task.status === 'queued', click: () => manager.pause(id) },
      { label: 'Lanjutkan', enabled: task.status === 'paused' || task.status === 'error' || task.status === 'scheduled', click: () => manager.resume(id) },
      { label: 'Batalkan', enabled: task.status !== 'completed', click: async () => { await manager.cancel(id) } },
      { label: 'Hapus dari daftar', click: async () => { await manager.remove(id) } },
      { type: 'separator' },
      { label: 'Salin URL', click: () => { clipboard.writeText(task.url) } },
    ]
    const menu = Menu.buildFromTemplate(template)
    menu.popup({ window: win })
    return { ok: true }
  })

  ipcMain.handle('app:check-update', async (_e, manual = true) => { await checkForUpdates(manual); return { ok: true } })
  ipcMain.handle('app:download-update', async () => {
    if (!updateInfo || !updateInfo.assetUrl) {
      return { ok: false, error: 'Tidak ada asset update yang bisa diunduh' }
    }
    try {
      const dir = path.join(app.getPath('userData'), 'updates')
      await fsp.mkdir(dir, { recursive: true })
      const file = path.join(dir, `SwiftGet-Setup-${updateInfo.version}.exe`)
      updateDownloadPath = file
      const res = await fetch(updateInfo.assetUrl, { headers: { 'User-Agent': 'SwiftGet' } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const total = Number(res.headers.get('content-length') || 0)
      const reader = res.body.getReader()
      const ws = fs.createWriteStream(file)
      let received = 0
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        ws.write(Buffer.from(value))
        received += value.length
        if (win && !win.isDestroyed()) win.webContents.send('update:progress', { received, total })
      }
      await new Promise((resolve, reject) => { ws.end(() => resolve()); ws.on('error', reject) })
      if (win && !win.isDestroyed()) win.webContents.send('update:downloaded', { path: file })
      return { ok: true, path: file }
    } catch (err) {
      if (win && !win.isDestroyed()) win.webContents.send('update:error', { message: err.message })
      return { ok: false, error: err.message }
    }
  })
  ipcMain.handle('app:install-update', async () => {
    if (!updateDownloadPath) return { ok: false, error: 'Update belum diunduh' }
    try {
      const { spawn } = require('node:child_process')
      const child = spawn(updateDownloadPath, ['/S'], { detached: true, stdio: 'ignore' })
      child.unref()
      setTimeout(() => app.quit(), 500)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('shell:open-external', async (_e, url) => { try { await shell.openExternal(url); return { ok: true } } catch (e) { return { ok: false, error: e.message } } })
  ipcMain.handle('bridge:info', () => ({ active: !!bridge, port: bridge ? bridge.port : null }))

  ipcMain.handle('extension:open', async () => {
    const dir = extensionDir()
    const err = await shell.openPath(dir)
    return err ? { ok: false, error: err } : { ok: true, path: dir }
  })

  ipcMain.handle('settings:set', (_e, patch) => {
    const next = manager.setSettings(patch)
    if (patch && patch.launchAtLogin != null) applyLaunchAtLogin(next.launchAtLogin)
    if (patch && patch.clipboardWatch != null) updateClipboardWatcher()
    return next
  })

  ipcMain.handle('dialog:dir', async () => {
    const res = await dialog.showOpenDialog(win, {
      title: 'Pilih folder unduhan',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (res.canceled || !res.filePaths[0]) return null
    return res.filePaths[0]
  })

  createWindow()
  if (manager.settings.trayIcon) createTray()
  if (pendingProtocolUrl) {
    setTimeout(() => {
      if (win && !win.isDestroyed()) {
        win.show(); win.focus()
        win.webContents.send('video:open', pendingProtocolUrl)
        pendingProtocolUrl = null
      }
    }, 500)
  }
  setTimeout(() => checkForUpdates(false), 5000)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  quitting = true
  if (clipTimer) clearInterval(clipTimer)
  if (bridge) bridge.close().catch(() => {})
  if (tray) { try { tray.destroy() } catch {} tray = null }
  if (manager) manager.dispose()
})
