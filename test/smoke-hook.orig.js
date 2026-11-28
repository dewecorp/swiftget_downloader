'use strict'
const http = require('node:http')

module.exports = function smokeHook({ app, win, manager }) {
  win.webContents.on('did-finish-load', async () => {
    try {
      await new Promise((r) => setTimeout(r, 2000))
      // POST youtube url to bridge
      const res = await fetch('http://127.0.0.1:46521/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Origin': 'chrome-extension://abc' },
        body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw' }),
      })
      const data = await res.json()
      console.log('BRIDGE YT RESULT:', JSON.stringify(data))
      await new Promise((r) => setTimeout(r, 8000))
      const visible = await win.webContents.executeJavaScript(`!document.getElementById('dlg-video').classList.contains('hidden')`)
      const opts = await win.webContents.executeJavaScript(`document.getElementById('video-format').options.length`)
      console.log('DIALOG VISIBLE:', visible, 'FORMAT OPTIONS:', opts)
      const info = await win.webContents.executeJavaScript(`document.getElementById('video-info').textContent`)
      console.log('VIDEO INFO:', info)
      const err = await win.webContents.executeJavaScript(`document.getElementById('video-error').textContent`)
      console.log('VIDEO ERROR:', err)
      app.exit(0)
    } catch (err) {
      console.error('FAIL', err)
      app.exit(1)
    }
  })
}