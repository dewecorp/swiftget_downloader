'use strict'

const { EventEmitter } = require('node:events')
const path = require('node:path')
const fsp = require('node:fs/promises')
const { randomUUID } = require('node:crypto')
const { SegmentedDownload, sanitizeName } = require('./segmented')
const { isVideoUrl } = require('./video-url')
const { resolveDir, categoryFor } = require('./categories')

const DEFAULT_SETTINGS = {
  maxConcurrent: 3,
  segments: 8,
  speedLimit: 0,
  autoResume: true,
  launchAtLogin: false,
  clipboardWatch: false,
  autoUpdateCheck: false,
  bridgeEnabled: true,
  closeToTray: false,
  trayIcon: false,
  videoFormat: 'bv*+ba/b',
  defaultDir: '',
  categories: {
    all: '',
    images: '',
    documents: '',
    music: '',
    video: '',
    compressed: '',
    programs: '',
    other: '',
  },
}

function planSegments(totalSize, conns, ranges = true) {
  if (!ranges) return [{ start: 0, end: null, downloaded: 0 }]
  if (!totalSize || totalSize <= 0) return [{ start: 0, end: null, downloaded: 0 }]
  const n = Math.max(1, Math.min(conns, Math.ceil(totalSize / (256 * 1024))))
  const chunk = Math.floor(totalSize / n)
  const segments = []
  let start = 0
  for (let i = 0; i < n; i++) {
    const end = i === n - 1 ? totalSize - 1 : start + chunk - 1
    segments.push({ start, end, downloaded: 0 })
    start = end + 1
  }
  return segments
}

async function uniquePath(filePath) {
  const dir = path.dirname(filePath)
  const ext = path.extname(filePath)
  const base = path.basename(filePath, ext)
  let candidate = filePath
  for (let i = 1; i < 1000; i++) {
    try {
      await fsp.access(candidate)
      candidate = path.join(dir, `${base} (${i})${ext}`)
    } catch {
      return candidate
    }
  }
  return path.join(dir, `${base}-${Date.now()}${ext}`)
}

class DownloadManager extends EventEmitter {
  constructor({ stateFile, defaultDir, ytdlp }) {
    super()
    this.stateFile = stateFile
    this.defaultDir = defaultDir
    this.ytdlp = ytdlp || null
    this.tasks = new Map()
    this.active = new Map()
    this.settings = { ...DEFAULT_SETTINGS }
    this._speeds = new Map()
    this._lastSample = new Map()
    this._saveTimer = null
    this._ticker = null
    this._schedTimers = []
  }

  async init() {
    try {
      const raw = JSON.parse(await fsp.readFile(this.stateFile, 'utf8'))
      if (Array.isArray(raw.tasks)) {
        for (const t of raw.tasks) this.tasks.set(t.id, t)
      }
      this.settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) }
    } catch {
      /* first run */
    }
    for (const t of this.tasks.values()) {
      if (t.status === 'scheduled' && t.scheduledAt && t.scheduledAt > Date.now()) {
        /* keep scheduled */
      } else if (t.status === 'scheduled') {
        t.status = 'queued'
        t.scheduledAt = null
      } else if (t.status === 'downloading' || t.status === 'queued') {
        t.status = this.settings.autoResume ? 'queued' : 'paused'
      }
      t.speed = 0
      t.error = t.status === 'error' ? t.error : null
    }
    if (!this.settings.videoFormat || this.settings.videoFormat === 'best') {
      this.settings.videoFormat = 'bv*+ba/b'
    }
    this._ticker = setInterval(() => this._tick(), 500)
    if (this._ticker.unref) this._ticker.unref()
    this._emit()
    this._schedule()
    this._armScheduler()
  }

  dispose() {
    if (this._ticker) clearInterval(this._ticker)
    if (this._saveTimer) clearTimeout(this._saveTimer)
    for (const t of this._schedTimers || []) clearTimeout(t)
    this._schedTimers = []
    for (const dl of this.active.values()) dl.abort()
    this.active.clear()
  }

  list() {
    return [...this.tasks.values()]
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      .map((t) => ({
        id: t.id,
        kind: t.kind || 'file',
        url: t.url,
        name: t.name,
        dir: t.dir,
        filePath: t.filePath,
        totalSize: t.totalSize ?? null,
        downloaded: t.downloaded || 0,
        status: t.status,
        error: t.error || null,
        speed: t.status === 'downloading' ? this._speeds.get(t.id) || 0 : 0,
        connections: t.segments ? t.segments.length : 0,
        createdAt: t.createdAt,
        completedAt: t.completedAt || null,
      scheduledAt: t.scheduledAt || null,
      }))
  }

  getSettings() {
    return { ...this.settings }
  }

  setSettings(patch = {}) {
    const next = { ...this.settings }
    if (patch.maxConcurrent != null) next.maxConcurrent = Math.min(10, Math.max(1, Number(patch.maxConcurrent) || 1))
    if (patch.segments != null) next.segments = Math.min(16, Math.max(1, Number(patch.segments) || 1))
    if (patch.speedLimit != null) next.speedLimit = Math.max(0, Math.floor(Number(patch.speedLimit) || 0))
    if (patch.autoResume != null) next.autoResume = !!patch.autoResume
    if (patch.launchAtLogin != null) next.launchAtLogin = !!patch.launchAtLogin
    if (patch.clipboardWatch != null) next.clipboardWatch = !!patch.clipboardWatch
    if (patch.autoUpdateCheck != null) next.autoUpdateCheck = !!patch.autoUpdateCheck
    if (patch.bridgeEnabled != null) next.bridgeEnabled = !!patch.bridgeEnabled
    if (patch.closeToTray != null) next.closeToTray = !!patch.closeToTray
    if (patch.trayIcon != null) next.trayIcon = !!patch.trayIcon
    if (patch.videoFormat != null && String(patch.videoFormat).trim()) next.videoFormat = String(patch.videoFormat).trim()
    if (patch.defaultDir != null) next.defaultDir = String(patch.defaultDir || '')
    if (patch.categories && typeof patch.categories === 'object') {
      next.categories = { ...(next.categories || {}), ...patch.categories }
    }
    this.settings = next
    for (const dl of this.active.values()) dl.limiter.setRate(next.speedLimit)
    this._save()
    this._emit()
    this._schedule()
    this._armScheduler()
    return this.getSettings()
  }

  async addTask({ url, dir, filename, start, scheduledAt }) {
    if (!url || typeof url !== 'string') throw new Error('URL wajib diisi')
    let parsed
    try {
      parsed = new URL(url.trim())
    } catch {
      throw new Error('URL tidak valid')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Hanya http/https yang didukung')
    }
    if (isVideoUrl(parsed.toString())) {
      const err = new Error('URL video terdeteksi. Pilih format di jendela Video.')
      err.code = 'VIDEO_URL'
      throw err
    }
    const id = randomUUID()
    const task = {
      id,
      kind: 'file',
      url: parsed.toString(),
      name: filename ? sanitizeName(filename) : null,
      dir: dir || this.settings.defaultDir || this.defaultDir,
      filePath: null,
      partPath: null,
      resolvedUrl: null,
      totalSize: null,
      ranges: true,
      prepared: false,
      downloaded: 0,
      segments: [],
      status: scheduledAt ? 'scheduled' : (start === false ? 'paused' : 'queued'),
      scheduledAt: scheduledAt || null,
      error: null,
      createdAt: Date.now(),
      completedAt: null,
      headers: {},
    }
    this.tasks.set(id, task)
    this._emit()
    this._save()
    this._schedule()
    this._armScheduler()
    return id
  }

  async addVideoTask({ url, formatId, dir, title, start, scheduledAt }) {
    if (!url || typeof url !== 'string') throw new Error('URL wajib diisi')
    if (!formatId) throw new Error('Format wajib dipilih')
    let parsed
    try {
      parsed = new URL(url.trim())
    } catch {
      throw new Error('URL tidak valid')
    }
    const id = randomUUID()
    const task = {
      id,
      kind: 'video',
      url: parsed.toString(),
      formatId: String(formatId),
      name: title ? sanitizeName(title) : null,
      dir: dir || resolveDir(this.settings, title || url, this.defaultDir),
      filePath: null,
      partPath: null,
      resolvedUrl: null,
      totalSize: null,
      ranges: false,
      prepared: true,
      downloaded: 0,
      segments: [],
      status: scheduledAt ? 'scheduled' : (start === false ? 'paused' : 'queued'),
      scheduledAt: scheduledAt || null,
      error: null,
      createdAt: Date.now(),
      completedAt: null,
      headers: {},
    }
    this.tasks.set(id, task)
    this._emit()
    this._save()
    this._schedule()
    this._armScheduler()
    return id
  }

  pause(id) {
    const task = this.tasks.get(id)
    if (!task) return
    const dl = this.active.get(id)
    task.scheduledAt = null
    task.status = 'paused'
    task.speed = 0
    if (dl) dl.pause()
    this._emit()
    this._save()
  }

  resume(id) {
    const task = this.tasks.get(id)
    if (!task) return
    if (task.status === 'downloading' || task.status === 'queued' || task.status === 'completed') return
    task.scheduledAt = null
    task.status = 'queued'
    task.error = null
    this._emit()
    this._save()
    this._schedule()
  }

  pauseAll() {
    for (const t of this.tasks.values()) {
      if (t.status === 'downloading' || t.status === 'queued') this.pause(t.id)
    }
  }

  resumeAll() {
    for (const t of this.tasks.values()) {
      if (t.status === 'paused' || t.status === 'error') this.resume(t.id)
    }
  }

  async remove(id) {
    const task = this.tasks.get(id)
    if (!task) return
    if (task.status === 'downloading' || task.status === 'queued' || task.status === 'paused' || task.status === 'scheduled') {
      await this.cancel(id)
      return
    }
    this.tasks.delete(id)
    this._emit()
    this._save()
  }

  async cancel(id) {
    const task = this.tasks.get(id)
    if (!task) return
    task.status = 'cancelled'
    const dl = this.active.get(id)
    if (dl) dl.abort()
    if (task.partPath) await fsp.rm(task.partPath, { force: true }).catch(() => {})
    this.tasks.delete(id)
    this._speeds.delete(id)
    this._lastSample.delete(id)
    this._emit()
    this._save()
    this._schedule()
  }

  async clearCompleted() {
    for (const [id, t] of [...this.tasks.entries()]) {
      if (t.status === 'completed' || t.status === 'error') this.tasks.delete(id)
    }
    this._emit()
    this._save()
  }

  _tick() {
    const now = Date.now()
    for (const [id, dl] of this.active) {
      const prev = this._lastSample.get(id)
      if (prev) {
        const dt = (now - prev.t) / 1000
        if (dt > 0) this._speeds.set(id, Math.max(0, Math.round((dl.downloaded - prev.bytes) / dt)))
      }
      this._lastSample.set(id, { t: now, bytes: dl.downloaded })
      const task = this.tasks.get(id)
      if (task) task.downloaded = dl.downloaded
    }
    this._emit()
    if (this.active.size > 0) this._save()
  }

  _emit() {
    this.emit('update', this.list())
  }

  _schedule() {
    let activeCount = 0
    for (const t of this.tasks.values()) if (t.status === 'downloading') activeCount++
    let slots = this.settings.maxConcurrent - activeCount
    if (slots <= 0) return
    for (const t of this.tasks.values()) {
      if (slots <= 0) break
      if (t.status === 'queued') {
        slots -= 1
        this._start(t)
      }
    }
  }

  _armScheduler() {
    for (const t of this._schedTimers || []) clearTimeout(t)
    this._schedTimers = []
    for (const t of this.tasks.values()) {
      if (t.status !== 'scheduled' || !t.scheduledAt) continue
      const delay = t.scheduledAt - Date.now()
      if (delay <= 0) {
        t.status = 'queued'
        t.scheduledAt = null
        this._emit()
        this._save()
        this._schedule()
        continue
      }
      const timer = setTimeout(() => {
        const task = this.tasks.get(t.id)
        if (task && task.status === 'scheduled') {
          task.status = 'queued'
          task.scheduledAt = null
          this._emit()
          this._save()
          this._schedule()
        }
      }, delay)
      if (timer.unref) timer.unref()
      this._schedTimers.push(timer)
    }
  }

  async _start(task) {
    if (task.kind === 'video') return this._startVideo(task)
    task.status = 'downloading'
    task.error = null
    this._speeds.set(task.id, 0)
    this._emit()

    try {
      await fsp.mkdir(task.dir, { recursive: true })

      if (!task.prepared) {
        const info = await SegmentedDownload.probe(task.url, task.headers)
        if (info.contentType && info.contentType.toLowerCase().startsWith('text/html') && !info.disposition) {
          const err = new Error('URL ini halaman web, bukan file unduhan. Untuk video pakai tombol Video.')
          err.code = 'HTML_PAGE'
          throw err
        }
        task.resolvedUrl = info.finalUrl
        task.totalSize = info.totalSize
        task.ranges = info.ranges
        if (!task.name) task.name = sanitizeName(info.name)
        task.filePath = path.join(task.dir, task.name)
        task.partPath = path.join(task.dir, `.${task.name}.${task.id.slice(0, 8)}.part`)
        task.segments = planSegments(info.totalSize, this.settings.segments, info.ranges)
        await fsp.writeFile(task.partPath, Buffer.alloc(0))
        task.prepared = true
      } else {
        // resume path: validate temp file + segment layout
        let partOk = false
        try {
          const st = await fsp.stat(task.partPath)
          partOk = st.isFile()
        } catch {
          partOk = false
        }
        const segTotal = task.segments.reduce((a, s) => a + s.downloaded, 0)
        if (!partOk || segTotal !== task.downloaded || (task.totalSize != null && !task.ranges)) {
          task.segments = planSegments(task.totalSize, this.settings.segments, task.ranges)
          task.downloaded = 0
          await fsp.writeFile(task.partPath, Buffer.alloc(0))
        }
      }

      if (task.totalSize === 0) {
        const final = await uniquePath(task.filePath)
        await fsp.writeFile(final, Buffer.alloc(0))
        await fsp.rm(task.partPath, { force: true }).catch(() => {})
        task.filePath = final
        task.status = 'completed'
        task.completedAt = Date.now()
        return
      }

      const dl = new SegmentedDownload({
        url: task.resolvedUrl || task.url,
        partPath: task.partPath,
        headers: task.headers,
        segments: task.segments,
        totalSize: task.totalSize,
        ranges: task.ranges,
        speedLimit: this.settings.speedLimit,
      })
      this.active.set(task.id, dl)
      this._lastSample.set(task.id, { t: Date.now(), bytes: dl.downloaded })
      await dl.run()

      if (task.status === 'paused' || task.status === 'cancelled') return

      const final = await uniquePath(task.filePath)
      await fsp.rename(task.partPath, final)
      task.filePath = final
      task.downloaded = task.totalSize ?? task.downloaded
      task.status = 'completed'
      task.completedAt = Date.now()
      task.speed = 0
    } catch (err) {
      if (task.status === 'paused' || task.status === 'cancelled') return
      task.status = 'error'
      task.error = err && err.message ? err.message : String(err)
      task.speed = 0
    } finally {
      this.active.delete(task.id)
      this._speeds.delete(task.id)
      this._lastSample.delete(task.id)
      this._save()
      this._emit()
      this._schedule()
    }
  }

  async _startVideo(task) {
    task.status = 'downloading'
    task.error = null
    this._speeds.set(task.id, 0)
    const tracker = { downloaded: task.downloaded || 0, pause: () => {} }
    this.active.set(task.id, tracker)
    this._lastSample.set(task.id, { t: Date.now(), bytes: tracker.downloaded })
    this._emit()

    try {
      if (!this.ytdlp) throw new Error('Modul yt-dlp tidak tersedia')
      await fsp.mkdir(task.dir, { recursive: true })
      await this.ytdlp.ensure()

      const handle = this.ytdlp.download(task.url, task.formatId, task.dir, (p) => {
        if (p.total) task.totalSize = p.total
        if (p.downloaded != null) {
          task.downloaded = p.downloaded
          tracker.downloaded = p.downloaded
        }
      })
      tracker.pause = () => handle.kill()

      const out = await handle.done
      if (task.status === 'paused' || task.status === 'cancelled') return

      task.filePath = out || null
      if (out) {
        task.name = path.basename(out)
        const st = await fsp.stat(out).catch(() => null)
        if (st) {
          task.totalSize = st.size
          task.downloaded = st.size
        }
      }
      task.status = 'completed'
      task.completedAt = Date.now()
    } catch (err) {
      if (task.status === 'paused' || task.status === 'cancelled') return
      task.status = 'error'
      task.error = err && err.message ? err.message : String(err)
    } finally {
      this.active.delete(task.id)
      this._speeds.delete(task.id)
      this._lastSample.delete(task.id)
      this._save()
      this._emit()
      this._schedule()
    }
  }

  _save() {
    if (this._saveTimer) return
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null
      this._flush().catch(() => {})
    }, 400)
    if (this._saveTimer.unref) this._saveTimer.unref()
  }

  async _flush() {
    const payload = {
      version: 1,
      settings: this.settings,
      tasks: [...this.tasks.values()].map((t) => ({
        ...t,
        speed: undefined,
      })),
    }
    const tmp = `${this.stateFile}.tmp`
    await fsp.mkdir(path.dirname(this.stateFile), { recursive: true })
    await fsp.writeFile(tmp, JSON.stringify(payload))
    await fsp.rename(tmp, this.stateFile)
  }
}

module.exports = DownloadManager
