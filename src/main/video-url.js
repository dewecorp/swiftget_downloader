'use strict'

// Deteksi URL halaman video yang harus ditangani yt-dlp, bukan unduhan file biasa.
const RULES = [
  { hosts: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'] },
  { hosts: ['vimeo.com'] },
  { hosts: ['dailymotion.com', 'dai.ly'] },
  { hosts: ['tiktok.com'] },
  { hosts: ['twitter.com', 'x.com'], path: /\/status(es)?\//i },
  { hosts: ['facebook.com', 'fb.watch'] },
  { hosts: ['instagram.com'], path: /\/(p|reel|tv)\//i },
  { hosts: ['twitch.tv'], path: /(\/videos\/|\/clip\/|[^/]+\/clip)/i },
  { hosts: ['soundcloud.com'] },
  { hosts: ['bilibili.com'] },
  { hosts: ['rumble.com'] },
  { hosts: ['odysee.com'] },
  { hosts: ['streamable.com'] },
  { hosts: ['vk.com', 'vkvideo.ru'], path: /video/i },
  { hosts: ['ok.ru'], path: /video/i },
  { hosts: ['archive.org'], path: /\/details\//i },
  { hosts: ['kick.com'] },
  { hosts: ['nicovideo.jp', 'nico.ms'] },
  { hosts: ['bandcamp.com'], path: /\/(track|album)\//i },
  { hosts: ['ted.com'], path: /\/talks\//i },
  { hosts: ['reddit.com'], path: /\/comments\//i },
]

function isVideoUrl(raw) {
  let u
  try {
    u = new URL(String(raw || '').trim())
  } catch {
    return false
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  for (const rule of RULES) {
    const match = rule.hosts.some((h) => host === h || host.endsWith(`.${h}`))
    if (!match) continue
    if (rule.path && !rule.path.test(u.pathname)) continue
    return true
  }
  return false
}

module.exports = { isVideoUrl }
