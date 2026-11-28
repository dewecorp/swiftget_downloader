'use strict'

function isWatchPage() {
  return /\/watch(\?|\/|$)/.test(location.pathname + location.search)
}

function removeButton() {
  const existing = document.getElementById('swiftget-yt-btn')
  if (existing) existing.remove()
}

function injectButton() {
  if (!isWatchPage()) {
    removeButton()
    return
  }
  if (document.getElementById('swiftget-yt-btn')) return

  const btn = document.createElement('button')
  btn.id = 'swiftget-yt-btn'
  btn.type = 'button'
  btn.textContent = '⇩ Unduh video (SwiftGet)'
  btn.style.cssText = [
    'position:fixed',
    'top:72px',
    'right:16px',
    'z-index:99999',
    'padding:8px 12px',
    'border-radius:8px',
    'border:1px solid #26324a',
    'background:linear-gradient(135deg,#5b8cff,#8b6cff)',
    'color:#fff',
    'font:600 12px/1 "Segoe UI",system-ui,sans-serif',
    'cursor:pointer',
    'box-shadow:0 4px 14px rgba(91,140,255,.45)',
  ].join(';')

  btn.addEventListener('click', () => {
    btn.disabled = true
    btn.textContent = 'Mengirim...'
    chrome.runtime.sendMessage({ type: 'downloadVideo', url: location.href }, (resp) => {
      btn.disabled = false
      if (resp && resp.ok) {
        btn.textContent = resp.id ? '✓ Terkirim ke SwiftGet' : '✓ Buka SwiftGet untuk pilih format'
        setTimeout(() => { btn.textContent = '⇩ Unduh video (SwiftGet)' }, 2500)
      } else {
        btn.textContent = '✗ Gagal'
        setTimeout(() => { btn.textContent = '⇩ Unduh video (SwiftGet)' }, 2500)
      }
    })
  })

  document.body.appendChild(btn)
}

// YouTube SPA navigation
let lastUrl = location.href
const observer = new MutationObserver(() => {
  if (location.href !== lastUrl) {
    lastUrl = location.href
    setTimeout(injectButton, 800)
  }
})
observer.observe(document.body, { childList: true, subtree: true })

setTimeout(injectButton, 1000)
