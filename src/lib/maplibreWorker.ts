import * as maplibregl from 'maplibre-gl'

let configured = false

export function ensureMapLibreWorker(): void {
  if (configured || typeof window === 'undefined') return
  configured = true
  try {
    const workerUrl = new URL('/maplibre-gl-worker.js', window.location.origin).href
    ;(maplibregl as any).setWorkerUrl?.(workerUrl)
  } catch {
    try {
      ;(maplibregl as any).setWorkerUrl?.('/maplibre-gl-worker.js')
    } catch {
      // ignore
    }
  }
}
