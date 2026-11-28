'use strict'

const http = require('node:http')
const https = require('node:https')
const fsp = require('node:fs/promises')
const RateLimiter = require('./limiter')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  Accept: '*/*',
  'Accept-Encoding': 'identity',
}

function openRequest(url, headers, signal) {
  return new Promise((resolve, reject) => {
    let u
    try {
      u = new URL(url)
    } catch {
      return reject(new Error('URL tidak valid'))
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return reject(new Error('Hanya http/https yang didukung'))
    }
    const mod = u.protocol === 'https:' ? https : http
    const req = mod.request(u, { method: 'GET', headers, signal }, resolve)
    req.setTimeout(45000, () => req.destroy(new Error('Koneksi timeout')))
    req.on('error', reject)
    req.end()
  })
}

function sanitizeName(name) {
  const cleaned = String(name || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 180)
  return cleaned || 'download'
}

function parseDisposition(cd) {
  if (!cd) return null
  let m = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(cd)
  if (m) {
    try {
      return decodeURIComponent(m[2].trim().replace(/^"|"$/g, ''))
    } catch {
      /* fall through */
    }
  }
  m = /filename\s*=\s*"?([^";]+)"?/i.exec(cd)
  if (m) return m[1].trim()
  return null
}

function nameFromUrl(url) {
  try {
    const u = new URL(url)
    const base = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '')
    return base || `download-${Date.now()}`
  } catch {
    return `download-${Date.now()}`
  }
}

class SegmentedDownload {
  /**
   * @param {object} opts
   * @param {string} opts.url            final (redirect-resolved) URL
   * @param {string} opts.partPath       temp file path
   * @param {object[]} opts.segments     [{start, end, downloaded}]
   * @param {number|null} opts.totalSize
   * @param {boolean} opts.ranges        server supports range requests
   * @param {number} opts.speedLimit     bytes/sec, 0 = unlimited
   */
  constructor(opts) {
    this.url = opts.url
    this.partPath = opts.partPath
    this.headers = { ...DEFAULT_HEADERS, ...(opts.headers || {}) }
    this.segments = opts.segments
    this.totalSize = opts.totalSize ?? null
    this.ranges = opts.ranges !== false
    this.retries = opts.retries ?? 6
    this.limiter = new RateLimiter(opts.speedLimit || 0)
    this.downloaded = this.segments.reduce((a, s) => a + (s.downloaded || 0), 0)
    this.paused = false
    this.aborted = false
    this._controllers = new Set()
  }

  static async probe(url, headers = {}) {
    const res = await fetch(url, {
      method: 'GET',
      headers: { ...DEFAULT_HEADERS, ...headers, Range: 'bytes=0-0' },
      redirect: 'follow',
    })
    const finalUrl = res.url || url
    let totalSize = null
    let ranges = false

    if (res.status === 206) {
      ranges = true
      const cr = res.headers.get('content-range') || ''
      const m = /\/(\d+)\s*$/.exec(cr)
      if (m) totalSize = Number(m[1])
    } else if (res.status === 200) {
      const cl = res.headers.get('content-length')
      if (cl != null && cl !== '') totalSize = Number(cl)
      ranges = (res.headers.get('accept-ranges') || '').toLowerCase().includes('bytes')
    } else if (res.status === 416) {
      totalSize = 0
      ranges = true
    } else {
      try {
        await res.body?.cancel()
      } catch {
        /* ignore */
      }
      throw new Error(`HTTP ${res.status} ${res.statusText || ''}`.trim())
    }

    const name = parseDisposition(res.headers.get('content-disposition')) || nameFromUrl(finalUrl)
    const contentType = res.headers.get('content-type') || ''
    const disposition = res.headers.get('content-disposition') || ''
    try {
      await res.body?.cancel()
    } catch {
      /* ignore */
    }
    return { finalUrl, totalSize, ranges, name: sanitizeName(name), contentType, disposition }
  }

  pause() {
    this.paused = true
    for (const ac of this._controllers) {
      try {
        ac.abort()
      } catch {
        /* ignore */
      }
    }
  }

  abort() {
    this.aborted = true
    this.pause()
  }

  async run() {
    const workers = this.segments.map((seg) => this._worker(seg))
    const results = await Promise.allSettled(workers)
    if (this.paused || this.aborted) return
    const failed = results.find((r) => r.status === 'rejected')
    if (failed) throw failed.reason
    if (this.totalSize != null) {
      const done = this.segments.reduce((a, s) => a + s.downloaded, 0)
      if (done < this.totalSize) throw new Error('Unduhan tidak lengkap')
    }
  }

  async _worker(seg) {
    let attempt = 0
    const segLen = seg.end == null ? Infinity : seg.end - seg.start + 1

    while (!this.paused && !this.aborted) {
      if (seg.downloaded >= segLen) return
      const start = seg.start + seg.downloaded
      const ac = new AbortController()
      this._controllers.add(ac)
      let fh = null
      try {
        const headers = { ...this.headers }
        if (seg.end != null) headers.Range = `bytes=${start}-${seg.end}`
        else if (start > 0) headers.Range = `bytes=${start}-`

        const res = await openRequest(this.url, headers, ac.signal)
        if (seg.end != null && res.statusCode !== 206) {
          res.resume()
          throw new Error(`Server menolak range request (HTTP ${res.statusCode})`)
        }
        if (res.statusCode !== 200 && res.statusCode !== 206) {
          res.resume()
          throw new Error(`HTTP ${res.statusCode}`)
        }

        fh = await fsp.open(this.partPath, 'r+')
        let pos = start
        if (seg.end == null && res.statusCode === 200 && start > 0) {
          // server mengabaikan Range: mulai ulang dari awal
          seg.downloaded = 0
          this.downloaded = Math.max(0, this.downloaded - start)
          pos = 0
        }
        for await (const chunk of res) {
          if (this.paused || this.aborted) break
          if (this.limiter.rate) await this.limiter.take(chunk.length)
          if (this.paused || this.aborted) break
          await fh.write(chunk, 0, chunk.length, pos)
          pos += chunk.length
          seg.downloaded += chunk.length
          this.downloaded += chunk.length
        }

        if (this.paused || this.aborted) return
        const complete =
          seg.end == null
            ? this.totalSize == null || seg.downloaded >= this.totalSize
            : seg.downloaded >= segLen
        if (!complete) {
          attempt += 1
          if (attempt > this.retries) throw new Error('Koneksi berhenti sebelum selesai')
          await sleep(Math.min(20000, 400 * 2 ** attempt))
          continue
        }
        return
      } catch (err) {
        if (this.paused || this.aborted || ac.signal.aborted) return
        attempt += 1
        if (attempt > this.retries) throw err
        await sleep(Math.min(20000, 400 * 2 ** attempt))
      } finally {
        this._controllers.delete(ac)
        if (fh) await fh.close().catch(() => {})
      }
    }
  }
}

module.exports = { SegmentedDownload, sanitizeName, DEFAULT_HEADERS }
