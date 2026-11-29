import { createDetector } from './handInference.js'

import { createBodyTracker } from './checker/bodyTracking.js'

let detector, bodyTracker, bootBody, bodyError
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'start') {
      detector = await createDetector(new OffscreenCanvas(1, 1))
      self.postMessage({ ready: true })
      return
    }

    if (data.body && !bootBody) bootBody = createBodyTracker().then(value => { bodyTracker = value })
      .catch(error => { console.warn('Shoulder tracker could not start:', String(error)); bodyError = true })
    const start = performance.now()
    const result = detector.detectForVideo(data.frame, data.timestamp)
    let body = null
    if (data.body && bodyTracker && !bodyError) {
      try {
        body = bodyTracker.sample(data.frame, data.timestamp)
      } catch (error) {
        console.warn('Shoulder tracking stopped:', error)
        bodyError = true
        bodyTracker.close()
      }
    }
    self.postMessage({ result, body, bodyError, inferenceMs: performance.now() - start })
  } catch (error) {
    self.postMessage({ error: String(error) })
  } finally {
    data.frame?.close()
  }
}
