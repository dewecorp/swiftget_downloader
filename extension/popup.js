'use strict'

const BASE = 'http://127.0.0.1:46521'

const dot = document.getElementById('dot')
const statusText = document.getElementById('status-text')
const intercept = document.getElementById('intercept')
const notify = document.getElementById('notify')
const sendBtn = document.getElementById('send')

async function ping() {
  try {
    const res = await fetch(`${BASE}/ping`, { cache: 'no-store' })
    return res.ok
  } catch {
    return false
  }
}

async function refreshStatus() {
  const online = await ping()
  dot.classList.toggle('on', online)
  statusText.textContent = online ? 'Aplikasi terhubung' : 'Aplikasi tidak berjalan'
  return online
}

async function loadSettings() {
  const stored = await chrome.storage.local.get({ intercept: true, notify: true })
  intercept.checked = stored.intercept !== false
  notify.checked = stored.notify !== false
}

intercept.addEventListener('change', () => {
  chrome.storage.local.set({ intercept: intercept.checked })
})

notify.addEventListener('change', () => {
  chrome.storage.local.set({ notify: notify.checked })
})

sendBtn.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab || !tab.url) {
    statusText.textContent = 'URL tab tidak tersedia'
    return
  }
  sendBtn.disabled = true
  try {
    const res = await fetch(`${BASE}/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: tab.url }),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok && data.ok) statusText.textContent = 'Terkirim ke SwiftGet'
    else statusText.textContent = `Gagal: ${data.error || res.status}`
  } catch {
    statusText.textContent = 'Aplikasi tidak berjalan'
  } finally {
    sendBtn.disabled = false
    refreshStatus()
  }
})

loadSettings()
refreshStatus()
setInterval(refreshStatus, 3000)
