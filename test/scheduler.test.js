'use strict'

const assert = require('node:assert')
const os = require('node:os')
const path = require('node:path')
const fsp = require('node:fs/promises')
const DownloadManager = require('../src/main/manager')

async function main() {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'swiftget-sched-'))
  const manager = new DownloadManager({
    stateFile: path.join(root, 'state.json'),
    defaultDir: path.join(root, 'dl'),
  })
  await manager.init()

  const future = Date.now() + 3600 * 1000
  const id = await manager.addTask({ url: 'http://127.0.0.1:1/file.bin', scheduledAt: future })
  let task = manager.list().find((t) => t.id === id)
  assert.strictEqual(task.status, 'scheduled')
  assert.strictEqual(task.scheduledAt, future)

  // resume manual -> langsung queued, jadwal dibatalkan
  manager.resume(id)
  task = manager.list().find((t) => t.id === id)
  assert.ok(['queued', 'downloading', 'error'].includes(task.status))
  assert.strictEqual(task.scheduledAt, null)

  // pause membersihkan jadwal
  manager.pause(id)
  task = manager.list().find((t) => t.id === id)
  assert.strictEqual(task.status, 'paused')

  // hapus task terjadwal
  const id2 = await manager.addTask({ url: 'http://127.0.0.1:1/other.bin', scheduledAt: future })
  await manager.remove(id2)
  assert.ok(!manager.list().some((t) => t.id === id2))

  manager.dispose()
  await fsp.rm(root, { recursive: true, force: true })
  console.log('semua test penjadwalan lulus')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
