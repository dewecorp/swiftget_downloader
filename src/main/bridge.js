'use strict'

const http = require('node:http')

const DEFAULT_PORT = 46521
const ORIGIN_RE = /^(chrome-extension|moz-extension|safari-web-extension|ms-browser-extension):\/\//
const MAX_BODY = 64 * 1024

function corsHeaders(origin) {
  const allowed = ORIGIN_RE.test(origin || '')
  return {
    'Access-Control-Allow-Origin': allowed ? origin : 'null',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  }
}

function sendJSON(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers,
  })
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Error('Body terlalu besar'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/**
 * Server HTTP lokal untuk ekstensi browser.
 * Hanya bind ke 127.0.0.1; POST dari origin non-ekstensi ditolak.
 */
async function startBridge({ port = DEFAULT_PORT, onAdd }) {
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin || ''
    const cors = corsHeaders(origin)
    const url = new URL(req.url, 'http://127.0.0.1')

    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors)
      return res.end()
    }

    if (req.method === 'GET' && url.pathname === '/ping') {
      return sendJSON(res, 200, { app: 'swiftget', ok: true, version: 1 }, cors)
    }

    if (req.method === 'POST' && url.pathname === '/add') {
      if (origin && !ORIGIN_RE.test(origin)) {
        return sendJSON(res, 403, { ok: false, error: 'Origin tidak diizinkan' }, cors)
      }
      let payload
      try {
        payload = JSON.parse((await readBody(req)) || '{}')
      } catch (err) {
        return sendJSON(res, 400, { ok: false, error: err.message }, cors)
      }
      try {
        const id = await onAdd({
          url: String(payload.url || '').trim(),
          filename: payload.filename ? String(payload.filename) : undefined,
          dir: payload.dir ? String(payload.dir) : undefined,
        })
        return sendJSON(res, 200, { ok: true, id }, cors)
      } catch (err) {
        return sendJSON(res, 400, { ok: false, error: err.message }, cors)
      }
    }

    return sendJSON(res, 404, { ok: false, error: 'Tidak ditemukan' }, cors)
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })

  return {
    port,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections?.()
      }),
  }
}

module.exports = { startBridge, DEFAULT_PORT }
