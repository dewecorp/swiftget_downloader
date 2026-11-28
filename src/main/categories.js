'use strict'

const CATEGORY_EXT = {
  images: new Set(['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'ico', 'tif', 'tiff', 'heic', 'heif', 'raw', 'psd']),
  documents: new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'rtf', 'csv', 'odt', 'ods', 'odp', 'epub', 'mobi', 'md', 'json', 'xml', 'html', 'htm']),
  music: new Set(['mp3', 'wav', 'flac', 'aac', 'ogg', 'wma', 'm4a', 'opus', 'aiff', 'ape', 'mid', 'midi']),
  video: new Set(['mp4', 'avi', 'mkv', 'mov', 'wmv', 'flv', 'webm', 'm4v', 'mpg', 'mpeg', '3gp', 'ts', 'vob']),
  compressed: new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'tgz', 'cab', 'iso', 'zst', 'lz4']),
  programs: new Set(['exe', 'msi', 'dmg', 'pkg', 'deb', 'rpm', 'apk', 'appimage', 'bat', 'cmd', 'ps1', 'sh']),
}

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

const CATEGORY_ORDER = ['all', 'images', 'documents', 'music', 'video', 'compressed', 'programs', 'other']

function extOf(nameOrUrl) {
  let s = String(nameOrUrl || '')
  try {
    const u = new URL(s)
    s = u.pathname
  } catch {
    /* keep */
  }
  s = s.split('?')[0].split('#')[0]
  const base = s.split('/').pop() || ''
  const idx = base.lastIndexOf('.')
  if (idx < 0) return ''
  return base.slice(idx + 1).toLowerCase()
}

function categoryFor(nameOrUrl) {
  const ext = extOf(nameOrUrl)
  if (!ext) return 'other'
  for (const [cat, set] of Object.entries(CATEGORY_EXT)) {
    if (set.has(ext)) return cat
  }
  return 'other'
}

function resolveDir(settings, nameOrUrl, fallback) {
  const cats = (settings && settings.categories) || {}
  const cat = categoryFor(nameOrUrl)
  const folder = cats[cat] || cats.all || (settings && settings.defaultDir) || fallback || ''
  return folder
}

module.exports = { CATEGORY_EXT, CATEGORY_LABEL, CATEGORY_ORDER, categoryFor, resolveDir, extOf }
