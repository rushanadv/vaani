import { createDetector } from './handInference.js'

let detector
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'start') {
      detector = await createDetector(new OffscreenCanvas(1, 1))
      self.postMessage({ ready: true })
      return
    }

    const start = performance.now()
    const result = detector.detectForVideo(data.frame, data.timestamp)
    self.postMessage({ result, inferenceMs: performance.now() - start })
  } catch (error) {
    self.postMessage({ error: String(error) })
  } finally {
    data.frame?.close()
  }
}
