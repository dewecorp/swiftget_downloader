'use strict'

const PORT = 46521
const BASE = `http://127.0.0.1:${PORT}`
const MENU_ID = 'swiftget-download-link'
const MENU_PAGE = 'swiftget-download-page'

async function settings() {
  const stored = await chrome.storage.local.get({ intercept: true, notify: true })
  return { intercept: stored.intercept !== false, notify: stored.notify !== false }
}

async function sendToApp(url, filename) {
  try {
    const res = await fetch(`${BASE}/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(filename ? { url, filename } : { url }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`)
    return { ok: true, id: data.id }
  } catch (err) {
    return { ok: false, error: err.message || 'SwiftGet tidak merespons' }
  }
}

async function notifyFailure(detail) {
  const { notify } = await settings()
  if (!notify) return
  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icon128.png',
    title: 'SwiftGet tidak menerima unduhan',
    message: `${detail}
Pastikan aplikasi SwiftGet sedang berjalan.`,
  })
}

function setupMenu() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: 'Unduh dengan SwiftGet',
      contexts: ['link'],
    })
    chrome.contextMenus.create({
      id: MENU_PAGE,
      title: 'Unduh video halaman ini dengan SwiftGet',
      contexts: ['page'],
      documentUrlPatterns: ['https://*.youtube.com/*', 'https://youtube.com/*'],
    })
  })
}

chrome.runtime.onInstalled.addListener(setupMenu)
chrome.runtime.onStartup.addListener(setupMenu)

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId === MENU_ID && info.linkUrl) {
    const res = await sendToApp(info.linkUrl)
    if (!res.ok) await notifyFailure(res.error)
    return
  }
  if (info.menuItemId === MENU_PAGE && info.pageUrl) {
    const res = await sendToApp(info.pageUrl)
    if (!res.ok) await notifyFailure(res.error)
  }
})

chrome.downloads.onCreated.addListener(async (item) => {
  const { intercept } = await settings()
  if (!intercept) return
  if (!/^https?:/i.test(item.url || '')) return
  if (item.byExtensionId) return

  try {
    await chrome.downloads.cancel(item.id)
    await chrome.downloads.erase({ id: item.id })
  } catch {
    /* sudah selesai/gagal */
  }

  const filename = item.filename ? item.filename.split(/[\\/]/).pop() : undefined
  const res = await sendToApp(item.url, filename)
  if (!res.ok) await notifyFailure(res.error)
})

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === 'downloadVideo' && msg.url) {
    sendToApp(msg.url).then((res) => sendResponse(res))
    return true
  }
})
