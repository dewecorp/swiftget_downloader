'use strict'

function removeButton() {
  const existing = document.getElementById('swiftget-dl-btn')
  if (existing) existing.remove()
}

function injectButton() {
  if (document.getElementById('swiftget-dl-btn')) return
  const btn = document.createElement('button')
  btn.id = 'swiftget-dl-btn'
  btn.type = 'button'
  btn.textContent = '⇩ Unduh halaman ini (SwiftGet)'
  btn.style.cssText = [
    'position:fixed',
    'top:12px',
    'right:12px',
    'z-index:2147483647',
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
      if (chrome.runtime.lastError || !resp) {
        // coba buka aplikasi via protokol
        try { window.location.href = 'swiftget://open?url=' + encodeURIComponent(location.href) } catch (e) {}
        btn.textContent = '✓ Membuka SwiftGet...'
        setTimeout(() => { btn.textContent = '⇩ Unduh halaman ini (SwiftGet)' }, 2500)
        return
      }
      if (resp && resp.ok) {
        btn.textContent = resp.id ? '✓ Terkirim ke SwiftGet' : '✓ Dibuka di SwiftGet'
        setTimeout(() => { btn.textContent = '⇩ Unduh halaman ini (SwiftGet)' }, 2500)
      } else {
        btn.textContent = '✗ ' + (resp && resp.error ? resp.error : 'Gagal')
        setTimeout(() => { btn.textContent = '⇩ Unduh halaman ini (SwiftGet)' }, 2500)
      }
    })
  })

  document.body.appendChild(btn)
}

// handle SPA navigation
let lastUrl = location.href
const observer = new MutationObserver(() => {
  if (location.href !== lastUrl) {
    lastUrl = location.href
    setTimeout(injectButton, 500)
  }
})
if (document.body) observer.observe(document.body, { childList: true, subtree: true })

setTimeout(injectButton, 800)
