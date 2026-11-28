'use strict'

const { contextBridge, ipcRenderer } = require('electron')

function subscribe(channel, cb) {
  const handler = (_e, payload) => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

contextBridge.exposeInMainWorld('api', {
  init: () => ipcRenderer.invoke('app:init'),
  addTask: (payload) => ipcRenderer.invoke('tasks:add', payload),
  pause: (id) => ipcRenderer.invoke('tasks:pause', id),
  resume: (id) => ipcRenderer.invoke('tasks:resume', id),
  pauseAll: () => ipcRenderer.invoke('tasks:pause-all'),
  resumeAll: () => ipcRenderer.invoke('tasks:resume-all'),
  cancel: (id) => ipcRenderer.invoke('tasks:cancel', id),
  remove: (id) => ipcRenderer.invoke('tasks:remove', id),
  contextMenu: (id) => ipcRenderer.invoke('tasks:menu', id),
  clearCompleted: () => ipcRenderer.invoke('tasks:clear-completed'),
  reveal: (id) => ipcRenderer.invoke('tasks:reveal', id),
  openFile: (id) => ipcRenderer.invoke('tasks:open', id),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  chooseDir: () => ipcRenderer.invoke('dialog:dir'),
  probeVideo: (url) => ipcRenderer.invoke('video:probe', url),
  addVideo: (payload) => ipcRenderer.invoke('video:add', payload),
  updateYtdlp: () => ipcRenderer.invoke('video:update'),
  videoStatus: () => ipcRenderer.invoke('video:status'),
  bridgeInfo: () => ipcRenderer.invoke('bridge:info'),
  openExtension: () => ipcRenderer.invoke('extension:open'),
  checkUpdate: (manual) => ipcRenderer.invoke('app:check-update', manual),
  downloadUpdate: () => ipcRenderer.invoke('app:download-update'),
  installUpdate: () => ipcRenderer.invoke('app:install-update'),
  onUpdateProgress: (cb) => subscribe('update:progress', cb),
  onUpdateDownloaded: (cb) => subscribe('update:downloaded', cb),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  onUpdateAvailable: (cb) => subscribe('update:available', cb),
  onUpdateNone: (cb) => subscribe('update:none', cb),
  onUpdateError: (cb) => subscribe('update:error', cb),
  confirmDownload: (decision) => ipcRenderer.invoke('download:confirm', decision),
  cancelDownload: (id) => ipcRenderer.invoke('download:cancel', id),
  onUpdate: (cb) => subscribe('tasks:update', cb),
  onClipboardUrl: (cb) => subscribe('clipboard:url', cb),
  onDownloadPrompt: (cb) => subscribe('download:prompt', cb),
  onVideoUpdate: (cb) => subscribe('video:update-progress', cb),
  onVideoOpen: (cb) => subscribe('video:open', cb),
})
