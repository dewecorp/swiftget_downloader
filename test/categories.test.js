'use strict'

const assert = require('node:assert')
const { categoryFor, resolveDir, CATEGORY_ORDER } = require('../src/main/categories')

function main() {
  assert.strictEqual(categoryFor('photo.JPG'), 'images')
  assert.strictEqual(categoryFor('doc.pdf'), 'documents')
  assert.strictEqual(categoryFor('song.mp3'), 'music')
  assert.strictEqual(categoryFor('clip.mp4'), 'video')
  assert.strictEqual(categoryFor('archive.zip'), 'compressed')
  assert.strictEqual(categoryFor('setup.exe'), 'programs')
  assert.strictEqual(categoryFor('unknown.xyz'), 'other')
  assert.strictEqual(categoryFor('https://example.com/path/file.PNG?x=1'), 'images')
  assert.strictEqual(categoryFor('noext'), 'other')

  const settings = {
    defaultDir: 'D:/dl',
    categories: { images: 'D:/img', documents: '', all: 'D:/all' },
  }
  assert.strictEqual(resolveDir(settings, 'a.png', 'D:/dl'), 'D:/img')
  assert.strictEqual(resolveDir(settings, 'b.pdf', 'D:/dl'), 'D:/all')
  assert.strictEqual(resolveDir(settings, 'c.exe', 'D:/dl'), 'D:/all')
  assert.strictEqual(resolveDir({}, 'x.zip', 'D:/dl'), 'D:/dl')
  assert.strictEqual(CATEGORY_ORDER.length, 8)
  console.log('semua test kategori lulus')
}

main()
