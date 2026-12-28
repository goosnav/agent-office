import { decode, encode } from 'jpeg-js'
import { PNG } from 'pngjs'
import { privateContent, privateName } from '../core/portable'
import type { DeskDisk } from './disk'

const maxBytes = 2 * 1024 * 1024
const sourcesLimit = 8192
const photo = /\.(jpe?g|png)$/i
type Picture = { title: string; read: (signal: AbortSignal) => Promise<string> }

function valid(ok: unknown): asserts ok {
  if (!ok) throw Error('Choose a supported JPEG or PNG from the art folder.')
}

function dimensions(width: number, height: number) {
  valid(width && height && width <= 2048 && height <= 2048 && width * height <= 3_000_000)
}

function pixels(b: Buffer, png: boolean) {
  if (png) {
    // The non-interlaced PNG path bounds inflation using the checked header.
    valid(b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a')
    valid(b.readUInt32BE(8) === 13 && b.toString('latin1', 12, 16) === 'IHDR' && b[28] === 0)
    dimensions(b.readUInt32BE(16), b.readUInt32BE(20))
    let chunks = 0
    for (let p = 33; p < b.length; ) {
      const size = b.readUInt32BE(p)
      const tag = b.toString('latin1', p + 4, p + 8)
      valid(++chunks <= 512 && tag !== 'IHDR' && tag !== 'acTL' && (tag !== 'PLTE' || size <= 768))
      p += 12 + size
      valid(p <= b.length && (p !== b.length || tag === 'IEND'))
    }
    return PNG.sync.read(b)
  }
  valid(b.readUInt16BE(0) === 0xffd8 && b.readUInt16BE(b.length - 2) === 0xffd9)
  // Locate the start-of-frame header before the first compressed scan.
  for (let p = 2; p + 9 < b.length; ) {
    valid(b[p] === 0xff && b[p + 1] !== 0xda)
    const marker = b[p + 1]
    const length = b.readUInt16BE(p + 2)
    valid(length >= 2 && p + 2 + length <= b.length)
    if (marker >= 0xc0 && marker <= 0xc2) {
      dimensions(b.readUInt16BE(p + 7), b.readUInt16BE(p + 5))
      return decode(b, { maxResolutionInMP: 3, maxMemoryUsageInMB: 96, tolerantDecoding: false })
    }
    p += 2 + length
  }
  throw Error('Missing JPEG frame.')
}

// Flatten transparency onto paper and average each pixel footprint. Encode only
// the new pixels, never source EXIF, comments, paths or the remote address.
function thumbnail(bytes: Buffer, png: boolean) {
  const src = pixels(bytes, png)
  dimensions(src.width, src.height)
  const scale = Math.min(96 / src.width, 72 / src.height, 1)
  const width = Math.max(1, Math.round(src.width * scale))
  const height = Math.max(1, Math.round(src.height * scale))
  const data = Buffer.alloc(width * height * 4, 255)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const right = Math.floor(((x + 1) * src.width) / width)
      const bottom = Math.floor(((y + 1) * src.height) / height)
      const sum = [0, 0, 0]
      let count = 0
      for (let j = Math.floor((y * src.height) / height); j < bottom; j++) {
        for (let i = Math.floor((x * src.width) / width); i < right; i++) {
          const k = (j * src.width + i) * 4
          for (let c = 0; c < 3; c++) sum[c] += 255 - ((255 - src.data[k + c]) * src.data[k + 3]) / 255
          count++
        }
      }
      for (let c = 0; c < 3; c++) data[(y * width + x) * 4 + c] = Math.round(sum[c] / count)
    }
  }
  for (const quality of [82, 58, 36]) {
    const uri = `data:image/jpeg;base64,${encode({ width, height, data }, quality).data.toString('base64')}`
    if (uri.length <= 8192) return uri
  }
  throw Error('Art thumbnail too large.')
}

// Validate the original spelling. URL normalization would hide explicit
// default ports, path traversal, empty credentials and escaped separators.
function allowed(url: string) {
  if (url.length > 512 || privateContent(url) || url.includes('..')) return false
  const wiki =
    /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/(thumb\/)?([a-f0-9])\/\2[a-f0-9]\/([A-Za-z0-9_.,()'-]+\.(?:jpe?g|png))(?:\/([1-9]\d{1,3})px-\3)?$/i.exec(
      url,
    )
  if (wiki) return wiki[1] ? Number(wiki[4]) <= 2048 : !wiki[4]
  if (
    !/^https:\/\/images\.unsplash\.com\/photo-\d{10,16}-[a-f0-9]{8,20}(?:\?[whq]=[1-9]\d{0,3}(?:&[whq]=[1-9]\d{0,3}){0,2})?$/.test(
      url,
    )
  )
    return false
  const params = new URL(url).searchParams
  return [...params].every(
    ([key, value]) => params.getAll(key).length === 1 && Number(value) <= (key === 'q' ? 100 : 2048),
  )
}

async function download(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    redirect: 'error',
    credentials: 'omit',
    headers: { Accept: 'image/jpeg, image/png', 'Accept-Encoding': 'identity' },
  })
  const reader = response.body?.getReader()
  valid(reader)
  try {
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    valid(response.status === 200 && !response.redirected && (type === 'image/jpeg' || type === 'image/png'))
    valid(Number(response.headers.get('content-length')) <= maxBytes)
    valid((response.headers.get('content-encoding') ?? 'identity') === 'identity')
    const bytes = Buffer.alloc(maxBytes)
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      valid(size + value.length <= maxBytes)
      bytes.set(value, size)
      size += value.length
    }
    return thumbnail(bytes.subarray(0, size), type === 'image/png')
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export function artGallery(disk: DeskDisk, folder: string, allowWeb = false): Picture[] {
  const base = [folder, 'library', 'art']
  const choices: Picture[] = []
  function add(title: string, load: Picture['read']) {
    if (
      Buffer.byteLength(title) > 64 ||
      !/^[\p{L}\p{N}][\p{L}\p{N} _.,()'-]{0,63}$/u.test(title) ||
      privateContent(title) ||
      privateName(title)
    )
      return
    if (choices.some((c) => c.title === title)) return
    choices.push({
      title,
      async read(signal) {
        signal.throwIfAborted()
        const uri = await load(signal)
        signal.throwIfAborted()
        return uri
      },
    })
  }
  try {
    for (const entry of disk.list(base, (name) => photo.test(name)).entries) {
      if (entry.kind !== 'file' || !entry.size || entry.size > maxBytes) continue
      add(entry.name.replace(photo, ''), async () =>
        thumbnail(disk.readBytes([...base, entry.name], maxBytes), /\.png$/i.test(entry.name)),
      )
      if (choices.length === 8) break
    }
    if (allowWeb) {
      const localCount = choices.length
      const path = [...base, 'sources.txt']
      const manifest = disk.read(path, sourcesLimit)
      for (const line of manifest.split(/\r?\n/)) {
        const [title, url, extra] = line.split('|').map((s) => s.trim())
        if (extra !== undefined || !url || !allowed(url)) continue
        add(title, async (signal) => {
          valid(disk.read(path, sourcesLimit) === manifest)
          return download(url, signal)
        })
        if (choices.length === localCount + 8) break
      }
      // Reserve room for both sources when the owner opts into web art.
      const web = choices.splice(localCount)
      choices.length = Math.min(localCount, Math.max(4, 8 - web.length))
      choices.push(...web.slice(0, 8 - choices.length))
    }
  } catch {
    // Missing or linked optional art never prevents the office from opening.
  }
  return choices
}
