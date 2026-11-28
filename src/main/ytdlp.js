'use strict'

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const http = require('node:http')
const https = require('node:https')
const { spawn } = require('node:child_process')

const RELEASE_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
const MIN_BINARY_SIZE = 5 * 1024 * 1024

const UNITS = { B: 1, KB: 1e3, KIB: 1024, MB: 1e6, MIB: 1024 ** 2, GB: 1e9, GIB: 1024 ** 3 }

function toBytes(value, unit) {
  const mult = UNITS[String(unit || '').toUpperCase()]
  return mult ? Math.round(Number(value) * mult) : null
}

function fetchToFile(url, dest, onProgress, redirects = 6) {
  return new Promise((resolve, reject) => {
    if (redirects < 0) return reject(new Error('Terlalu banyak redirect'))
    const mod = url.startsWith('https:') ? https : http
    const req = mod.get(
      url,
      { headers: { 'User-Agent': 'SwiftGet/0.1', Accept: '*/*' } },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume()
          const next = new URL(res.headers.location, url).toString()
          return fetchToFile(next, dest, onProgress, redirects - 1).then(resolve, reject)
        }
        if (res.statusCode !== 200) {
          res.resume()
          return reject(new Error(`HTTP ${res.statusCode}`))
        }
        const total = Number(res.headers['content-length']) || 0
        let got = 0
        const ws = fs.createWriteStream(dest)
        res.on('data', (chunk) => {
          got += chunk.length
          onProgress?.(got, total)
        })
        res.on('error', reject)
        res.pipe(ws)
        ws.on('error', reject)
        ws.on('finish', () => ws.close(() => resolve(dest)))
      },
    )
    req.on('error', reject)
    req.setTimeout(60000, () => req.destroy(new Error('Timeout unduh yt-dlp')))
  })
}

class YtDlp {
  constructor({ binDir, ffmpegPath = null }) {
    this.binDir = binDir
    this.binPath = path.join(binDir, 'yt-dlp.exe')
    this.ffmpegPath = ffmpegPath
    this._ready = null
  }

  async isInstalled() {
    try {
      const st = await fsp.stat(this.binPath)
      return st.size >= MIN_BINARY_SIZE
    } catch {
      return false
    }
  }

  async ensure(onProgress) {
    if (await this.isInstalled()) return this.binPath
    if (this._ready) return this._ready
    this._ready = this._install(onProgress).finally(() => {
      this._ready = null
    })
    return this._ready
  }

  async update(onProgress) {
    await fsp.rm(this.binPath, { force: true })
    return this.ensure(onProgress)
  }

  async version() {
    if (!(await this.isInstalled())) return null
    try {
      const { done } = this._run(['--version'], { timeoutMs: 10000 })
      return (await done).trim()
    } catch {
      return null
    }
  }

  async _install(onProgress) {
    await fsp.mkdir(this.binDir, { recursive: true })
    const tmp = `${this.binPath}.tmp`
    await fetchToFile(RELEASE_URL, tmp, onProgress)
    const st = await fsp.stat(tmp)
    if (st.size < MIN_BINARY_SIZE) {
      await fsp.rm(tmp, { force: true })
      throw new Error('Unduhan yt-dlp tidak valid')
    }
    await fsp.rm(this.binPath, { force: true })
    await fsp.rename(tmp, this.binPath)
    return this.binPath
  }

  _run(args, { onLine, timeoutMs = 0 } = {}) {
    const child = spawn(this.binPath, args, { windowsHide: true })
    let stdout = ''
    let stderr = ''
    const done = new Promise((resolve, reject) => {
      let timer = null
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          child.kill()
          reject(new Error('Waktu habis'))
        }, timeoutMs)
      }
      child.stdout.on('data', (chunk) => {
        const text = chunk.toString()
        stdout += text
        if (onLine) for (const line of text.split(/\r?\n/)) if (line) onLine(line)
      })
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString()
        if (stderr.length > 64 * 1024) stderr = stderr.slice(-32 * 1024)
      })
      child.on('error', (err) => {
        if (timer) clearTimeout(timer)
        reject(err)
      })
      child.on('close', (code) => {
        if (timer) clearTimeout(timer)
        if (code === 0) resolve(stdout)
        else reject(new Error(this._lastError(stderr) || `yt-dlp keluar dengan kode ${code}`))
      })
    })
    return { child, done }
  }

  _lastError(stderr) {
    const lines = stderr
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('WARNING:'))
    const err = lines.filter((l) => l.startsWith('ERROR:')).pop() || lines.pop()
    return err ? err.replace(/^ERROR:\s*/, '') : ''
  }

  async probe(url) {
    const { done } = this._run(['-J', '--no-playlist', '--no-warnings', '--no-colors', url], {
      timeoutMs: 90000,
    })
    const raw = await done
    let info
    try {
      info = JSON.parse(raw)
    } catch {
      throw new Error('Respons yt-dlp tidak valid')
    }
    const formats = (info.formats || [])
      .filter((f) => f.url && (f.vcodec !== 'none' || f.acodec !== 'none'))
      .map((f) => ({
        id: f.format_id,
        ext: f.ext,
        height: f.height || 0,
        fps: f.fps || null,
        vcodec: f.vcodec || 'none',
        acodec: f.acodec || 'none',
        filesize: f.filesize || f.filesize_approx || null,
        needsFfmpeg: (f.vcodec || 'none') !== 'none' && (f.acodec || 'none') === 'none',
        note: [
          f.format_note,
          f.height ? `${f.height}p${f.fps ? Math.round(f.fps) : ''}` : null,
          (f.vcodec || 'none') === 'none' ? 'audio saja' : null,
          (f.acodec || 'none') === 'none' ? 'tanpa audio' : null,
        ]
          .filter(Boolean)
          .join(' · '),
      }))
      .sort((a, b) => b.height - a.height || (b.filesize || 0) - (a.filesize || 0))
      .slice(0, 60)

    return {
      title: info.title || '',
      duration: info.duration || null,
      uploader: info.uploader || '',
      webpageUrl: info.webpage_url || url,
      formats,
    }
  }

  download(url, formatId, dir, onProgress) {
    const args = [
      '-f',
      formatId,
      '--no-playlist',
      '--newline',
      '--no-colors',
      '--no-warnings',
      '--no-mtime',
    ]
    if (this.ffmpegPath) args.push('--ffmpeg-location', this.ffmpegPath)
    args.push('-o', path.join(dir, '%(title).150B [%(id)s].%(ext)s'), url)

    let finalPath = null
    let total = null
    const reProgress = /\[download\]\s+([\d.]+)%\s+of\s+~?\s*([\d.]+)(\w+)(?:\s+at\s+([\d.]+)(\w+)\/s)?(?:\s+ETA\s+([\d:]+))?/
    const reDest = /\[download\] Destination: (.+)$/
    const reMerge = /\[Merger\] Merging formats into "(.+)"$/
    const reAlready = /\[download\] (.+) has already been downloaded$/

    const { child, done } = this._run(args, {
      onLine: (line) => {
        let m = reDest.exec(line)
        if (m) {
          finalPath = m[1].trim()
          return
        }
        m = reMerge.exec(line)
        if (m) {
          finalPath = m[1].trim()
          return
        }
        m = reAlready.exec(line)
        if (m) {
          finalPath = m[1].trim()
          return
        }
        m = reProgress.exec(line)
        if (m) {
          const pct = Number(m[1])
          const size = toBytes(m[2], m[3])
          if (size) total = size
          const speed = m[4] ? toBytes(m[4], m[5]) : null
          onProgress?.({
            percent: pct,
            downloaded: size ? Math.round((pct / 100) * size) : null,
            total: size,
            speed,
            eta: m[6] || null,
          })
        }
      },
    })

    const promise = done.then((stdout) => {
      if (!finalPath) {
        const m = /Destination: (.+)/.exec(stdout)
        if (m) finalPath = m[1].trim()
      }
      return finalPath
    })

    return {
      kill: () => {
        try {
          child.kill()
        } catch {
          /* ignore */
        }
      },
      done: promise,
      get total() {
        return total
      },
    }
  }
}

module.exports = YtDlp
