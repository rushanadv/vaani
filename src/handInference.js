const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm'
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

export async function createDetector(canvas) {
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
  const files = await FilesetResolver.forVisionTasks(WASM_URL, Boolean(canvas))
  return HandLandmarker.createFromOptions(files, {
    ...(canvas && { canvas }),
    baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.6,
    minTrackingConfidence: 0.6,
  })
}

export async function createMainInference() {
  const detector = await createDetector()
  return {
    mode: 'main',
    async detect(video, timestamp) {
      const started = performance.now()
      const result = detector.detectForVideo(video, timestamp)
      return { result, inferenceMs: performance.now() - started }
    },
    close: () => detector.close(),
  }
}

export function createWorkerInference(signal) {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' ||
      typeof createImageBitmap !== 'function') throw new Error('Worker video inference unavailable')

  const worker = new Worker(new URL('./handInference.worker.js', import.meta.url), { type: 'module' })
  let pending
  let closed = false
  function close() {
    if (closed) return
    closed = true
    worker.terminate()
    signal.removeEventListener('abort', close)
    clearTimeout(pending?.timeout)
    pending?.reject(new Error('Hand inference worker closed'))
    pending = null
  }

  function exchange(message, transfers, timeoutMs) {
    return new Promise((resolve, reject) => {
      pending = { resolve, reject, timeout: setTimeout(close, timeoutMs) }
      try {
        worker.postMessage(message, transfers)
      } catch (error) {
        clearTimeout(pending.timeout)
        pending = null
        reject(error)
      }
    })
  }

  worker.onmessage = ({ data }) => {
    const request = pending
    pending = null
    clearTimeout(request?.timeout)
    if (data.error) request?.reject(new Error(data.error))
    else request?.resolve(data)
  }
  worker.onerror = close
  worker.onmessageerror = close
  signal.addEventListener('abort', close, { once: true })
  return exchange({ type: 'start' }, [], 12000).then(() => ({
    mode: 'worker',
    async detect(video, timestamp) {
      const frame = await createImageBitmap(video)
      if (closed) {
        frame.close()
        throw new Error('Hand inference worker closed')
      }
      try {
        return await exchange({ type: 'frame', frame, timestamp }, [frame], 2500)
      } catch (error) {
        frame.close()
        throw error
      }
    },
    close,
  })).catch((error) => {
    close()
    throw error
  })
}
