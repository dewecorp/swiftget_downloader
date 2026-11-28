'use strict'

const $ = (sel) => document.querySelector(sel)

const STATUS_LABEL = {
  queued: 'Dalam antrean',
  downloading: 'Mengunduh',
  paused: 'Dijeda',
  completed: 'Selesai',
  error: 'Gagal',
}

const CATEGORY_ORDER = ['all', 'images', 'documents', 'music', 'video', 'compressed', 'programs', 'other']
const CATEGORY_LABEL = {
  all: 'Semua / Default',
  images: 'Gambar',
  documents: 'Dokumen',
  music: 'Musik',
  video: 'Video',
  compressed: 'Arsip',
  programs: 'Program',
  other: 'Lainnya',
}

const state = {
  tasks: [],
  settings: {},
  meta: {},
  filter: 'all',
  selectedId: null,
  videoInfo: null,
  clipboardUrl: null,
  pendingDownloadId: null,
}

const els = {
  rows: $('#rows'),
  empty: $('#empty'),
  stItems: $('#st-items'),
  stActive: $('#st-active'),
  stSpeed: $('#st-speed'),
  stBridge: $('#st-bridge'),
  stVersion: $('#st-version'),
  bridgeInfo: $('#bridge-info'),

  tbAdd: $('#tb-add'),
  tbBatch: $('#tb-batch'),
  tbVideo: $('#tb-video'),
  tbResume: $('#tb-resume'),
  tbPause: $('#tb-pause'),
  tbRemove: $('#tb-remove'),
  tbFolder: $('#tb-folder'),
  tbSettings: $('#tb-settings'),
  menuAdd: $('#menu-add'),
  menuVideo: $('#menu-video'),
  menuSettings: $('#menu-settings'),
  menuAbout: $('#menu-about'),

  toast: $('#toast'),
  toastUrl: $('#toast-url'),
  toastAdd: $('#toast-add'),
  toastIgnore: $('#toast-ignore'),

  dlgAdd: $('#dlg-add'),
  addUrl: $('#add-url'),
  addDir: $('#add-dir'),
  addBrowse: $('#add-browse'),
  addName: $('#add-name'),
  addScheduleEnable: $('#add-schedule-enable'),
  addScheduleField: $('#add-schedule-field'),
  addSchedule: $('#add-schedule'),
  addError: $('#add-error'),
  addOk: $('#add-ok'),

  dlgVideo: $('#dlg-video'),
  videoUrl: $('#video-url'),
  videoProbe: $('#video-probe'),
  videoInfo: $('#video-info'),
  videoFormat: $('#video-format'),
  videoStart: $('#video-start'),
  videoError: $('#video-error'),

  dlgDownload: $('#dlg-download'),
  dlgBatch: $('#dlg-batch'),
  batchUrls: $('#batch-urls'),
  batchDir: $('#batch-dir'),
  batchBrowse: $('#batch-browse'),
  batchStatus: $('#batch-status'),
  batchOk: $('#batch-ok'),
  dlUrl: $('#dl-url'),
  dlName: $('#dl-name'),
  dlSize: $('#dl-size'),
  dlCategory: $('#dl-category'),
  dlDir: $('#dl-dir'),
  dlBrowse: $('#dl-browse'),
  dlStart: $('#dl-start'),
  dlScheduleEnable: $('#dl-schedule-enable'),
  dlScheduleField: $('#dl-schedule-field'),
  dlSchedule: $('#dl-schedule'),
  dlError: $('#dl-error'),
  dlOk: $('#dl-ok'),

  dlgSettings: $('#dlg-settings'),
  setDir: $('#set-dir'),
  setBrowse: $('#set-browse'),
  setSegments: $('#set-segments'),
  setConcurrent: $('#set-concurrent'),
  setSpeed: $('#set-speed'),
  setVformat: $('#set-vformat'),
  setAutoResume: $('#set-autoresume'),
  setLogin: $('#set-login'),
  setClipboard: $('#set-clipboard'),
  setBridgeEnabled: $('#set-bridge-enabled'),
  setCloseTray: $('#set-close-tray'),
  setTrayIcon: $('#set-tray-icon'),
  setAutoUpdate: $('#set-autoupdate'),
  setYtdlp: $('#set-ytdlp'),
  setYtdlpUpdate: $('#set-ytdlp-update'),
  setFfmpeg: $('#set-ffmpeg'),
  setBridge: $('#set-bridge'),
  setExtOpen: $('#set-ext-open'),
  setSave: $('#set-save'),

  dlgAbout: $('#dlg-about'),
  aboutVersion: $('#about-version'),
  aboutCheck: $('#about-check'),
  dlgUpdate: $('#dlg-update'),
  updMsg: $('#upd-msg'),
  updNotes: $('#upd-notes'),
  updAction: $('#upd-action'),
  updProgressWrap: $('#upd-progress-wrap'),
  updProgressFill: $('#upd-progress-fill'),
  updProgressPct: $('#upd-progress-pct'),
}

/* ---------- format helpers ---------- */

function fmtBytes(n) {
  if (n == null) return '?'
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i += 1
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`
}

function fmtSpeed(n) {
  return n ? `${fmtBytes(n)}/s` : '0 KB/s'
}

function fmtEta(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '-'
  const s = Math.round(seconds)
  if (s < 60) return `${s} dtk`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} mnt ${s % 60} dtk`
  const h = Math.floor(m / 60)
  return `${h} jam ${m % 60} mnt`
}

function fmtDuration(seconds) {
  if (!seconds) return ''
  const s = Math.round(seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rest = s % 60
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
    : `${m}:${String(rest).padStart(2, '0')}`
}

function el(tag, cls, text) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text != null) node.textContent = text
  return node
}

function show(node) {
  node.classList.remove('hidden')
}

function hide(node) {
  node.classList.add('hidden')
}

function setError(node, msg) {
  if (!msg) {
    hide(node)
    node.textContent = ''
    return
  }
  node.textContent = msg
  show(node)
}

/* ---------- rendering ---------- */

function selectedTask() {
  return state.tasks.find((t) => t.id === state.selectedId) || null
}

function renderCounts() {
  const counts = { all: state.tasks.length, downloading: 0, queued: 0, completed: 0, paused: 0, error: 0, scheduled: 0, video: 0 }
  for (const t of state.tasks) {
    if (counts[t.status] != null) counts[t.status] += 1
    if (t.kind === 'video') counts.video += 1
  }
  for (const key of Object.keys(counts)) {
    const node = document.getElementById(`c-${key}`)
    if (node) node.textContent = String(counts[key])
  }
}

function buildRow(t) {
  const row = el('div', `row${t.id === state.selectedId ? ' selected' : ''}`)
  row.dataset.id = t.id

  const nameCell = el('div', 'name')
  const icon = el('span', `file-icon${t.kind === 'video' ? ' video' : ''}`, t.kind === 'video' ? '▶' : '⇩')
  const textWrap = el('div', 'name-text')
  textWrap.append(el('div', 'name-title', t.name || 'Menunggu info file...'))
  textWrap.append(el('div', 'name-sub', t.error ? t.error : t.url))
  nameCell.append(icon, textWrap)

  const sizeText = t.totalSize
    ? `${fmtBytes(t.downloaded)} / ${fmtBytes(t.totalSize)}`
    : fmtBytes(t.downloaded)
  const sizeCell = el('div', 'col size', sizeText)

  const pct = t.totalSize ? Math.min(100, (t.downloaded / t.totalSize) * 100) : 0
  const wrap = el('div', 'progress-wrap')
  const bar = el('div', `progress-bar${!t.totalSize && t.status === 'downloading' ? ' indeterminate' : ''}`)
  const fill = el('div')
  fill.style.width = `${pct.toFixed(1)}%`
  bar.append(fill)
  wrap.append(bar, el('span', 'progress-pct', t.totalSize ? `${pct.toFixed(0)}%` : ''))

  const statusCell = el('div', `col status-text ${t.status}`, STATUS_LABEL[t.status] || t.status)
  const speedCell = el('div', 'col speed', t.status === 'downloading' ? fmtSpeed(t.speed) : '-')
  const etaCell = el(
    'div',
    'col eta',
    t.status === 'downloading' && t.totalSize && t.speed > 0
      ? fmtEta((t.totalSize - t.downloaded) / t.speed)
      : '-',
  )

  row.append(nameCell, sizeCell, wrap, statusCell, speedCell, etaCell)
  return row
}

function render() {
  renderCounts()

  const visible = state.tasks.filter((t) => {
    if (state.filter === 'all') return true
    if (state.filter === 'video') return t.kind === 'video'
    return t.status === state.filter
  })

  if (state.selectedId && !state.tasks.some((t) => t.id === state.selectedId)) {
    state.selectedId = null
  }

  els.rows.textContent = ''
  for (const t of visible) els.rows.append(buildRow(t))
  els.empty.classList.toggle('hidden', visible.length > 0)

  const active = state.tasks.filter((t) => t.status === 'downloading')
  const totalSpeed = active.reduce((sum, t) => sum + (t.speed || 0), 0)
  els.stItems.textContent = `${state.tasks.length} item`
  els.stActive.textContent = `${active.length} aktif`
  els.stSpeed.textContent = fmtSpeed(totalSpeed)
  els.stVersion.textContent = state.meta.version ? `v${state.meta.version}` : ''

  const sel = selectedTask()
  els.tbRemove.disabled = !sel
  els.tbFolder.disabled = !sel
}

function setBridgeText(info) {
  const text = info && info.active ? `Ekstensi: 127.0.0.1:${info.port}` : 'Ekstensi: tidak aktif'
  els.bridgeInfo.textContent = text
  els.stBridge.textContent = text
  els.setBridge.textContent = info && info.active ? `Bridge aktif di 127.0.0.1:${info.port}` : 'Bridge tidak aktif'
}

/* ---------- dialogs ---------- */

function openDialog(node) {
  show(node)
}

function closeDialog(node) {
  if (node === els.dlgDownload && state.pendingDownloadId) {
    window.api.cancelDownload(state.pendingDownloadId)
    state.pendingDownloadId = null
  }
  hide(node)
}

function openAdd(url = '') {
  els.addUrl.value = url
  els.addDir.value = state.settings.defaultDir || state.meta.defaultDir || ''
  els.addName.value = ''
  els.addScheduleEnable.checked = false
  els.addScheduleField.classList.add('hidden')
  els.addSchedule.value = ''
  setError(els.addError, '')
  openDialog(els.dlgAdd)
  els.addUrl.focus()
  els.addUrl.select()
}

async function openVideo(url = '') {
  els.videoUrl.value = url
  els.videoInfo.textContent = ''
  els.videoFormat.textContent = ''
  els.videoStart.disabled = true
  state.videoInfo = null
  setError(els.videoError, '')
  openDialog(els.dlgVideo)
  els.videoUrl.focus()
  if (url) await probeVideo()
}

function openBatch() {
  els.batchUrls.value = ''
  els.batchDir.value = state.settings.defaultDir || state.meta.defaultDir || ''
  els.batchStatus.textContent = ''
  openDialog(els.dlgBatch)
  els.batchUrls.focus()
}

async function probeVideo() {
  const url = els.videoUrl.value.trim()
  setError(els.videoError, '')
  state.videoInfo = null
  els.videoFormat.textContent = ''
  els.videoStart.disabled = true
  if (!url) {
    setError(els.videoError, 'URL video wajib diisi')
    return
  }
  els.videoProbe.disabled = true
  els.videoProbe.textContent = 'Mengambil...'
  els.videoInfo.textContent = 'Menyiapkan yt-dlp (unduh otomatis saat pertama kali)...'
  try {
    const res = await window.api.probeVideo(url)
    if (!res.ok) {
      setError(els.videoError, res.error)
      els.videoInfo.textContent = ''
      return
    }
    state.videoInfo = res.info
    const meta = [res.info.title, res.info.uploader, fmtDuration(res.info.duration)]
      .filter(Boolean)
      .join(' · ')
    els.videoInfo.textContent = `${meta} · ${res.info.formats.length} format`

    const curated = [
      ['Terbaik (video+audio)', 'bv*+ba/b'],
      ['1080p (video+audio)', 'bv*[height<=1080]+ba/b[height<=1080]'],
      ['720p (video+audio)', 'bv*[height<=720]+ba/b[height<=720]'],
      ['480p (video+audio)', 'bv*[height<=480]+ba/b[height<=480]'],
      ['360p (video+audio)', 'bv*[height<=360]+ba/b[height<=360]'],
      ['Audio saja (m4a)', 'ba[ext=m4a]/ba'],
    ]
    const quick = document.createElement('optgroup')
    quick.label = 'Pilihan cepat'
    for (const [label, value] of curated) {
      const opt = document.createElement('option')
      opt.value = value
      opt.textContent = label
      quick.append(opt)
    }
    els.videoFormat.append(quick)

    if (res.info.formats.length) {
      const raw = document.createElement('optgroup')
      raw.label = 'Format spesifik'
      for (const f of res.info.formats) {
        const opt = document.createElement('option')
        opt.value = f.id
        const size = f.filesize ? ` · ${fmtBytes(f.filesize)}` : ''
        const ff = f.needsFfmpeg ? ' · video-only' : ''
        opt.textContent = `${f.note || f.ext} [${f.ext}]${size}${ff}`
        raw.append(opt)
      }
      els.videoFormat.append(raw)
    }
    els.videoStart.disabled = false
  } catch (err) {
    setError(els.videoError, err.message || 'Gagal mengambil format')
  } finally {
    els.videoProbe.disabled = false
    els.videoProbe.textContent = 'Ambil format'
  }
}

async function refreshSettingsStatus() {
  els.setYtdlp.textContent = 'yt-dlp: memeriksa...'
  els.setFfmpeg.textContent = 'ffmpeg: memeriksa...'
  try {
    const st = await window.api.videoStatus()
    els.setYtdlp.textContent = st.installed
      ? `yt-dlp: terpasang${st.version ? ` (${st.version})` : ''}`
      : 'yt-dlp: belum terpasang (diunduh otomatis saat dipakai)'
    els.setFfmpeg.textContent = st.ffmpeg
      ? 'ffmpeg: tersedia (format video-only bisa digabung)'
      : 'ffmpeg: tidak ditemukan (format video-only tidak bisa digabung)'
  } catch {
    els.setYtdlp.textContent = 'yt-dlp: gagal memeriksa'
    els.setFfmpeg.textContent = 'ffmpeg: gagal memeriksa'
  }
  try {
    setBridgeText(await window.api.bridgeInfo())
  } catch {
    /* ignore */
  }
}

function openSettings() {
  const s = state.settings
  els.setDir.value = s.defaultDir || state.meta.defaultDir || ''
  els.setSegments.value = String(s.segments || 8)
  els.setConcurrent.value = String(s.maxConcurrent || 3)
  els.setSpeed.value = String(Math.round((s.speedLimit || 0) / 1024))
  els.setVformat.value = s.videoFormat || 'bv*+ba/b'
  els.setAutoResume.checked = s.autoResume !== false
  els.setLogin.checked = !!s.launchAtLogin
  els.setClipboard.checked = !!s.clipboardWatch
  els.setBridgeEnabled.checked = s.bridgeEnabled !== false
  els.setCloseTray.checked = s.closeToTray !== false
  els.setTrayIcon.checked = !!s.trayIcon
  els.setAutoUpdate.checked = s.autoUpdateCheck !== false
  const cats = s.categories || {}
  for (const key of CATEGORY_ORDER) {
    const input = document.getElementById(`cat-${key}`)
    if (input) input.value = cats[key] || ''
  }
  openDialog(els.dlgSettings)
  refreshSettingsStatus()
}

/* ---------- actions ---------- */

function openDownloadDialog(data) {
  state.pendingDownloadId = data.id
  els.dlUrl.value = data.url
  els.dlName.value = data.filename || ''
  els.dlSize.value = data.size ? fmtBytes(data.size) : 'Tidak diketahui'
  els.dlCategory.value = data.category || 'other'
  const cats = state.settings.categories || {}
  const folder =
    data.suggestedDir || cats[els.dlCategory.value] || cats.all || state.settings.defaultDir || state.meta.defaultDir || ''
  els.dlDir.value = folder
  els.dlStart.checked = true
  els.dlScheduleEnable.checked = false
  els.dlScheduleField.classList.add('hidden')
  els.dlSchedule.value = ''
  setError(els.dlError, '')
  openDialog(els.dlgDownload)
  els.dlName.focus()
  els.dlName.select()
}

async function confirmDownload() {
  if (!state.pendingDownloadId) return
  const name = els.dlName.value.trim()
  if (!name) {
    setError(els.dlError, 'Nama file wajib diisi')
    return
  }
  els.dlOk.disabled = true
  try {
    let scheduledAt = null
    if (els.dlScheduleEnable.checked && els.dlSchedule.value) {
      scheduledAt = new Date(els.dlSchedule.value).getTime()
      if (!Number.isFinite(scheduledAt) || scheduledAt <= Date.now()) scheduledAt = null
    }
    await window.api.confirmDownload({
      id: state.pendingDownloadId,
      filename: name,
      dir: els.dlDir.value,
      category: els.dlCategory.value,
      start: scheduledAt ? false : els.dlStart.checked,
      scheduledAt,
    })
    state.pendingDownloadId = null
    closeDialog(els.dlgDownload)
  } catch (err) {
    setError(els.dlError, err.message || 'Gagal')
  } finally {
    els.dlOk.disabled = false
  }
}

async function addFromDialog() {
  const url = els.addUrl.value.trim()
  if (!url) {
    setError(els.addError, 'URL wajib diisi')
    return
  }
  setError(els.addError, '')
  els.addOk.disabled = true
  try {
    let scheduledAt = null
  if (els.addScheduleEnable.checked && els.addSchedule.value) {
    scheduledAt = new Date(els.addSchedule.value).getTime()
    if (!Number.isFinite(scheduledAt) || scheduledAt <= Date.now()) scheduledAt = null
  }
  const res = await window.api.addTask({
      url,
      dir: els.addDir.value,
      filename: els.addName.value.trim() || undefined,
      scheduledAt,
    })
    if (!res.ok) {
      if (res.code === 'VIDEO_URL') {
        closeDialog(els.dlgAdd)
        await openVideo(url)
        return
      }
      setError(els.addError, res.error)
      return
    }
    closeDialog(els.dlgAdd)
  } finally {
    els.addOk.disabled = false
  }
}

async function addVideoFromDialog() {
  const formatId = els.videoFormat.value
  if (!formatId || !state.videoInfo) {
    setError(els.videoError, 'Pilih format dulu')
    return
  }
  els.videoStart.disabled = true
  try {
    const res = await window.api.addVideo({
      url: els.videoUrl.value.trim(),
      formatId,
      dir: state.settings.defaultDir || state.meta.defaultDir,
      title: state.videoInfo.title,
    })
    if (!res.ok) {
      setError(els.videoError, res.error)
      return
    }
    closeDialog(els.dlgVideo)
    els.videoUrl.value = ''
    els.videoFormat.textContent = ''
    els.videoInfo.textContent = ''
    state.videoInfo = null
  } finally {
    els.videoStart.disabled = false
  }
}

async function saveSettings() {
  const categories = {}
  for (const key of CATEGORY_ORDER) {
    const input = document.getElementById(`cat-${key}`)
    categories[key] = input ? input.value.trim() : ''
  }
  const patch = {
    defaultDir: els.setDir.value,
    segments: Number(els.setSegments.value) || 8,
    maxConcurrent: Number(els.setConcurrent.value) || 3,
    speedLimit: Math.round((Number(els.setSpeed.value) || 0) * 1024),
    videoFormat: els.setVformat.value.trim() || 'bv*+ba/b',
    autoResume: els.setAutoResume.checked,
    launchAtLogin: els.setLogin.checked,
    clipboardWatch: els.setClipboard.checked,
    bridgeEnabled: els.setBridgeEnabled.checked,
    closeToTray: els.setCloseTray.checked,
    trayIcon: els.setTrayIcon.checked,
    categories,
  }
  state.settings = await window.api.setSettings(patch)
  closeDialog(els.dlgSettings)
  render()
}

async function actResume() {
  const sel = selectedTask()
  if (sel && (sel.status === 'paused' || sel.status === 'error')) await window.api.resume(sel.id)
  else await window.api.resumeAll()
}

async function actPause() {
  const sel = selectedTask()
  if (sel && (sel.status === 'downloading' || sel.status === 'queued')) await window.api.pause(sel.id)
  else await window.api.pauseAll()
}

async function actRemove() {
  const sel = selectedTask()
  if (!sel) return
  const label = sel.name || sel.url
  const ok = window.confirm(
    sel.status === 'completed'
      ? `Hapus "${label}" dari daftar? File tetap ada di folder.`
      : `Batalkan dan hapus "${label}" dari daftar?`,
  )
  if (!ok) return
  await window.api.remove(sel.id)
  state.selectedId = null
  render()
}

/* ---------- events ---------- */

els.tbAdd.addEventListener('click', () => openAdd())
els.menuAdd.addEventListener('click', () => openAdd())
els.tbVideo.addEventListener('click', () => openVideo())
els.menuVideo.addEventListener('click', () => openVideo())
els.tbResume.addEventListener('click', actResume)
els.tbPause.addEventListener('click', actPause)
els.tbRemove.addEventListener('click', actRemove)
els.tbFolder.addEventListener('click', async () => {
  const sel = selectedTask()
  if (sel) await window.api.reveal(sel.id)
})
els.tbSettings.addEventListener('click', openSettings)
els.menuSettings.addEventListener('click', openSettings)
els.menuAbout.addEventListener('click', () => openDialog(els.dlgAbout))
els.aboutCheck.addEventListener('click', async () => {
  els.aboutCheck.disabled = true
  els.aboutCheck.textContent = 'Memeriksa...'
  try { await window.api.checkUpdate(true) } finally {
    els.aboutCheck.disabled = false
    els.aboutCheck.textContent = 'Periksa pembaruan'
  }
})

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const node = document.getElementById(btn.dataset.close)
    if (node) closeDialog(node)
  })
})

document.querySelectorAll('.modal').forEach((modal) => {
  modal.addEventListener('mousedown', (e) => {
    if (e.target !== modal) return
    if (modal === els.dlgDownload && state.pendingDownloadId) {
      window.api.cancelDownload(state.pendingDownloadId)
      state.pendingDownloadId = null
    }
    hide(modal)
  })
})

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (state.pendingDownloadId && !els.dlgDownload.classList.contains('hidden')) {
      window.api.cancelDownload(state.pendingDownloadId)
      state.pendingDownloadId = null
    }
    document.querySelectorAll('.modal:not(.hidden)').forEach((m) => hide(m))
    hide(els.toast)
  }
  if (e.key === 'Enter') {
    if (!els.dlgAdd.classList.contains('hidden')) {
      e.preventDefault()
      addFromDialog()
    } else if (!els.dlgVideo.classList.contains('hidden')) {
      e.preventDefault()
      probeVideo()
    }
  }
})

els.rows.addEventListener('click', (e) => {
  const row = e.target.closest('.row')
  state.selectedId = row ? row.dataset.id : null
  render()
})

els.rows.addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.row')
  if (!row) return
  state.selectedId = row.dataset.id
  render()
  window.api.contextMenu(row.dataset.id)
  e.preventDefault()
})

els.rows.addEventListener('dblclick', async (e) => {
  const row = e.target.closest('.row')
  if (!row) return
  const task = state.tasks.find((t) => t.id === row.dataset.id)
  if (!task) return
  if (task.status === 'completed') await window.api.openFile(task.id)
  else if (task.status === 'downloading' || task.status === 'queued') await window.api.pause(task.id)
  else await window.api.resume(task.id)
})

document.querySelectorAll('.cat').forEach((cat) => {
  cat.addEventListener('click', () => {
    document.querySelectorAll('.cat').forEach((c) => c.classList.remove('active'))
    cat.classList.add('active')
    state.filter = cat.dataset.filter
    state.selectedId = null
    render()
  })
})

els.addBrowse.addEventListener('click', async () => {
  const dir = await window.api.chooseDir()
  if (dir) els.addDir.value = dir
})
els.setBrowse.addEventListener('click', async () => {
  const dir = await window.api.chooseDir()
  if (dir) els.setDir.value = dir
})
els.addScheduleEnable.addEventListener('change', () => {
  els.addScheduleField.classList.toggle('hidden', !els.addScheduleEnable.checked)
})
els.dlScheduleEnable.addEventListener('change', () => {
  els.dlScheduleField.classList.toggle('hidden', !els.dlScheduleEnable.checked)
})
els.addOk.addEventListener('click', addFromDialog)
els.videoProbe.addEventListener('click', probeVideo)
els.videoStart.addEventListener('click', addVideoFromDialog)
els.tbBatch.addEventListener('click', openBatch)
els.batchBrowse.addEventListener('click', async () => {
  const dir = await window.api.chooseDir()
  if (dir) els.batchDir.value = dir
})
els.batchOk.addEventListener('click', async () => {
  const lines = els.batchUrls.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)
  if (!lines.length) {
    els.batchStatus.textContent = 'Tidak ada URL'
    return
  }
  els.batchOk.disabled = true
  let ok = 0
  let fail = 0
  const dir = els.batchDir.value
  for (const url of lines) {
    try {
      const res = await window.api.addTask({ url, dir })
      if (res.ok) ok += 1
      else fail += 1
    } catch {
      fail += 1
    }
  }
  els.batchStatus.textContent = `Selesai: ${ok} ditambahkan, ${fail} gagal.`
  els.batchOk.disabled = false
})
els.dlBrowse.addEventListener('click', async () => {
  const dir = await window.api.chooseDir()
  if (dir) els.dlDir.value = dir
})
els.dlCategory.addEventListener('change', () => {
  const cats = state.settings.categories || {}
  const folder = cats[els.dlCategory.value] || cats.all || state.settings.defaultDir || state.meta.defaultDir
  if (folder) els.dlDir.value = folder
})
els.dlOk.addEventListener('click', confirmDownload)
els.setSave.addEventListener('click', saveSettings)
els.setExtOpen.addEventListener('click', async () => {
  const res = await window.api.openExtension()
  if (!res.ok) window.alert(res.error || 'Folder ekstensi tidak ditemukan')
})

els.setYtdlpUpdate.addEventListener('click', async () => {
  els.setYtdlpUpdate.disabled = true
  els.setYtdlp.textContent = 'yt-dlp: mengunduh...'
  try {
    const res = await window.api.updateYtdlp()
    if (!res.ok) {
      els.setYtdlp.textContent = `yt-dlp: gagal - ${res.error}`
      return
    }
    await refreshSettingsStatus()
  } finally {
    els.setYtdlpUpdate.disabled = false
  }
})

els.toastAdd.addEventListener('click', () => {
  const url = state.clipboardUrl
  hide(els.toast)
  if (url) openAdd(url)
})
els.toastIgnore.addEventListener('click', () => hide(els.toast))

document.querySelectorAll('.cat-browse').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const dir = await window.api.chooseDir()
    if (dir) {
      const input = document.getElementById(`cat-${btn.dataset.cat}`)
      if (input) input.value = dir
    }
  })
})

/* ---------- boot ---------- */

async function boot() {
  state.meta = await window.api.init()
  state.tasks = state.meta.tasks || []
  state.settings = state.meta.settings || {}
  if (!state.settings.defaultDir) state.settings.defaultDir = state.meta.defaultDir
  els.aboutVersion.textContent = state.meta.version ? `v${state.meta.version}` : ''
  setBridgeText(state.meta.bridge || { active: false })
  render()

  window.api.onDownloadPrompt((data) => {
    openDownloadDialog(data)
  })

  window.api.onUpdate((tasks) => {
    state.tasks = tasks
    render()
  })

  let pendingUpdateUrl = ''
  let pendingAssetUrl = ''
  window.api.onUpdateAvailable((data) => {
    pendingUpdateUrl = data.url
    pendingAssetUrl = data.assetUrl || ''
    els.updMsg.textContent = `Versi ${data.version} tersedia (saat ini ${state.meta.version}).`
    els.updNotes.textContent = data.notes || ''
    els.updProgressWrap.style.display = 'none'
    els.updAction.disabled = false
    els.updAction.textContent = pendingAssetUrl ? 'Unduh & Pasang' : 'Buka halaman'
    openDialog(els.dlgUpdate)
  })
  window.api.onUpdateNone(() => {
    window.alert('Aplikasi sudah versi terbaru.')
  })
  window.api.onUpdateError((e) => {
    window.alert(`Gagal memeriksa pembaruan: ${e.message}`)
  })
  els.updAction.addEventListener('click', async () => {
    if (!pendingAssetUrl) {
      if (pendingUpdateUrl) await window.api.openExternal(pendingUpdateUrl)
      closeDialog(els.dlgUpdate)
      return
    }
    els.updAction.disabled = true
    els.updProgressWrap.style.display = ''
    els.updProgressFill.style.width = '0%'
    els.updProgressPct.textContent = '0%'
    const res = await window.api.downloadUpdate()
    if (!res.ok) {
      window.alert('Gagal mengunduh update: ' + res.error)
      els.updAction.disabled = false
      return
    }
    els.updAction.textContent = 'Memasang...'
    await window.api.installUpdate()
  })
  window.api.onUpdateProgress(({ received, total }) => {
    const pct = total > 0 ? Math.round((received / total) * 100) : 0
    els.updProgressFill.style.width = pct + '%'
    els.updProgressPct.textContent = pct + '%'
  })

  window.api.onClipboardUrl((url) => {
    state.clipboardUrl = url
    els.toastUrl.textContent = url
    show(els.toast)
  })

  window.api.onVideoOpen((url) => {
    openVideo(url)
  })

  window.api.onVideoUpdate(({ got, total }) => {
    if (els.dlgSettings.classList.contains('hidden')) return
    els.setYtdlp.textContent = `yt-dlp: mengunduh ${total ? Math.round((got / total) * 100) : ''}%`
  })
}

boot()
