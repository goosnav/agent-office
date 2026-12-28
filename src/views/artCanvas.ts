import type { Art } from '../core/art'

// The pin schema bounds every coordinate and the dimensions of the local JPEG.
// Draw in 120 × 90 paper coordinates at the caller's current transform.
export async function paintArt(ctx: CanvasRenderingContext2D, art: Art): Promise<boolean> {
  ctx.save()
  try {
    if ('image' in art) {
      if (!art.image.startsWith('data:image/jpeg;base64,')) return false
      const image = new Image()
      image.src = art.image
      await image.decode()
      const scale = Math.min(120 / image.naturalWidth, 90 / image.naturalHeight)
      const w = image.naturalWidth * scale
      const h = image.naturalHeight * scale
      ctx.fillStyle = '#fff6e6'
      ctx.fillRect(0, 0, 120, 90)
      ctx.drawImage(image, (120 - w) / 2, (90 - h) / 2, w, h)
    } else {
      // A drawing can extend off its paper, never into a neighbouring atlas cell.
      ctx.beginPath()
      ctx.rect(0, 0, 120, 90)
      ctx.clip()
      ctx.fillStyle = art.paper
      ctx.fillRect(0, 0, 120, 90)
      for (const shape of art.shapes) {
        ctx.fillStyle = shape[1]
        if (shape[0] === 'text') {
          // Use only a local face. The worker cannot load a font or markup.
          ctx.font = `bold ${shape[6] ?? 12}px sans-serif`
          ctx.fillText(shape[2], shape[3], Math.min(shape[4], 87), Math.max(1, 118 - shape[3]))
          continue
        }
        if (shape[0] === 'rect') {
          ctx.fillRect(shape[2], shape[3], shape[4], shape[5])
          continue
        }
        ctx.beginPath()
        if (shape[0] === 'circle') ctx.arc(shape[2], shape[3], shape[4], 0, Math.PI * 2)
        else {
          const [, , ...p] = shape
          ctx.moveTo(p[0], p[1])
          for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1])
          ctx.closePath()
        }
        ctx.fill()
      }
    }
    return true
  } catch {
    return false
  } finally {
    ctx.restore()
  }
}
