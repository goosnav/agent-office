/** Validate even restored avatars before a loader in the UI receives bytes. */
export type Avatar = {
  bytes: ArrayBuffer
  clips: string[]
  width: number
  height: number
  depth: number
}

export async function validateAvatar(uri: string): Promise<Avatar> {
  if (!uri.startsWith('data:model/gltf-binary;base64,') || uri.length > 12_000_000) {
    throw Error('Choose a self-contained GLB under 8 MiB.')
  }
  const worker = new Worker(new URL('./spatialImport.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<Avatar>((resolve, reject) => {
    const timeout = window.setTimeout(() => finish('Avatar check timed out.'), 10000)
    function finish(error?: string, model?: Avatar) {
      window.clearTimeout(timeout)
      worker.terminate()
      if (error || !model) reject(Error(error ?? 'Invalid GLB.'))
      else resolve(model)
    }
    worker.onerror = () => finish('Cannot inspect this GLB. Try a smaller, self-contained file.')
    worker.onmessage = (e) => finish(e.data.error, e.data.model)
    worker.postMessage(uri)
  })
}
