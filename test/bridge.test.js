'use strict'

const http = require('node:http')
const assert = require('node:assert')
const { startBridge } = require('../src/main/bridge')

async function main() {
  const added = []
  const bridge = await startBridge({
    onAdd: async (payload) => {
      if (!payload.url) throw new Error('URL wajib diisi')
      added.push(payload)
      return 'task-1'
    },
  })
  const base = `http://127.0.0.1:${bridge.port}`

  // ping
  let res = await fetch(`${base}/ping`)
  assert.strictEqual(res.status, 200)
  let body = await res.json()
  assert.strictEqual(body.app, 'swiftget')
  console.log('ok  ping')

  // add dari origin ekstensi
  res = await fetch(`${base}/add`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'chrome-extension://abcdef' },
    body: JSON.stringify({ url: 'https://example.com/file.zip', filename: 'file.zip' }),
  })
  body = await res.json()
  assert.strictEqual(res.status, 200)
  assert.strictEqual(body.ok, true)
  assert.strictEqual(body.id, 'task-1')
  assert.strictEqual(added.length, 1)
  assert.strictEqual(added[0].url, 'https://example.com/file.zip')
  console.log('ok  POST /add dari origin ekstensi')

  // preflight CORS
  res = await fetch(`${base}/add`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'chrome-extension://abcdef',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  })
  assert.strictEqual(res.status, 204)
  assert.strictEqual(res.headers.get('access-control-allow-origin'), 'chrome-extension://abcdef')
  console.log('ok  preflight CORS')

  // origin web ditolak
  res = await fetch(`${base}/add`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
    body: JSON.stringify({ url: 'https://example.com/x' }),
  })
  assert.strictEqual(res.status, 403)
  console.log('ok  origin non-ekstensi ditolak')

  // payload invalid
  res = await fetch(`${base}/add`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  body = await res.json()
  assert.strictEqual(res.status, 400)
  assert.strictEqual(body.ok, false)
  console.log('ok  payload tanpa URL ditolak')

  // 404
  res = await fetch(`${base}/unknown`)
  assert.strictEqual(res.status, 404)
  console.log('ok  route tidak dikenal 404')

  await bridge.close()
  console.log('\nsemua test bridge lulus')
}

main().catch((err) => {
  console.error('TEST BRIDGE GAGAL:', err)
  process.exit(1)
})
