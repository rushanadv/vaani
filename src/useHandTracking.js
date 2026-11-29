import { useEffect, useRef, useState } from 'react'
import { createBodyFilter, createPoseFilter } from './practiceTracking.js'
import { resolveHands } from './handIdentity.js'
import { createMainInference, createWorkerInference } from './handInference.js'
const CAMERA_SETTINGS = {
  audio: false,
  video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
}
const FPS_SAMPLE_MS = 500

function recordRate(sample, now, duration = 0) {
  if (!sample.start) sample.start = now
  sample.frames = (sample.frames ?? 0) + 1
  sample.totalMs = (sample.totalMs ?? 0) + duration
  const elapsed = now - sample.start
  if (elapsed < FPS_SAMPLE_MS) return
  sample.fps = sample.frames * 1000 / elapsed
  sample.meanMs = sample.totalMs / sample.frames
  sample.start = now
  sample.frames = 0
  sample.totalMs = 0
}

function cameraError(error) {
  switch (error.name) {
    case 'NotAllowedError':
      return 'Camera access was blocked. Allow access in your browser and try again.'
    case 'NotFoundError':
      return 'No camera was found. Connect one and try again.'
    case 'NotReadableError':
      return 'The camera is unavailable. Close other apps using it and try again.'
    default:
      return 'The camera could not start. Check your camera and try again.'
  }
}

export function useHandTracking(videoRef, request, needsBody) {
  const bodyEnabled = useRef(needsBody)
  bodyEnabled.current = needsBody
  const bodyRef = useRef(null)
  const demoTrackingRef = useRef(false)
  const routedRef = useRef({})
  const handsRef = useRef({})
  const metricsRef = useRef({ render: {}, inference: {}, mode: null })
  const recordRender = (now) => recordRate(metricsRef.current.render, now)
  const startup = useRef(Promise.resolve())
  const [session, setSession] = useState(null)

  useEffect(() => {
    if (!request) return
    const video = videoRef.current
    const filter = createPoseFilter()
    const filterBody = createBodyFilter()
    const filterBodyWorld = createBodyFilter(1000)
    let routed = {}
    let cancelled = false
    let stream = null
    let inference = null
    let busy = false
    const abort = new AbortController()
    let frameId = 0
    let lastVideoTime = -1
    let isLive = false
    const hasVideoFrameCallback = typeof video.requestVideoFrameCallback === 'function'

    function scheduleFrame() {
      frameId = hasVideoFrameCallback
        ? video.requestVideoFrameCallback(detect)
        : requestAnimationFrame(detect)
    }

    function release() {
      if (hasVideoFrameCallback) video.cancelVideoFrameCallback(frameId)
      else cancelAnimationFrame(frameId)
      if (stream && video.srcObject === stream) {
        video.pause()
        video.srcObject = null
      }
      stream?.getTracks().forEach((track) => track.stop())
      stream = null
      abort.abort()
      inference?.close()
      inference = null
      handsRef.current = {}
      routedRef.current = {}
      bodyRef.current = null
      metricsRef.current.inference = {}
      metricsRef.current.latency = {}
      metricsRef.current.mode = null
      metricsRef.current.raw = []
    }

    function fail(message) {
      release()
      setSession({ request, status: 'error', message })
    }

    async function detect(now, metadata) {
      // Resubscribe immediately and discard new frames while a result is in flight.
      scheduleFrame()
      const videoTime = metadata?.mediaTime ?? video.currentTime
      if (busy || video.readyState < 2 || videoTime === lastVideoTime) return
      lastVideoTime = videoTime
      busy = true
      try {
        const bodyMode = bodyEnabled.current && (demoTrackingRef.current ? 'every-frame' : true)
        const { result, body, bodyError, inferenceMs } = await inference.detect(video, now, bodyMode)
        if (abort.signal.aborted) return
        const receivedMs = performance.now()
        metricsRef.current.raw = result.landmarks.map((_, i) => result.handedness[i]?.[0] ? `${result.handedness[i][0].categoryName} ${Math.round(result.handedness[i][0].score * 100)}%` : '?')
        const videoAspect = video.videoWidth / video.videoHeight
        routed = resolveHands(result, routed, now, receivedMs,
          Number.isFinite(videoAspect) && videoAspect > 0 ? videoAspect : undefined, demoTrackingRef.current ? .6 : undefined)
        routedRef.current = routed
        handsRef.current = filter(routed)
        recordRate(metricsRef.current.latency ??= {}, receivedMs, receivedMs - now)
        recordRate(metricsRef.current.inference, performance.now(), inferenceMs)
        if (body) bodyRef.current = { ...body, receivedMs, aspect: videoAspect,
          filteredBody: demoTrackingRef.current ? filterBody(body.body, receivedMs) : body.body,
          filteredBodyWorld: demoTrackingRef.current ? filterBodyWorld(body.bodyWorld, receivedMs) : body.bodyWorld }
        else if (bodyError) bodyRef.current = { error: bodyError }
        else if (!demoTrackingRef.current || receivedMs - (bodyRef.current?.receivedMs ?? -Infinity) > 300) bodyRef.current = null

        if (!isLive) {
          isLive = true
          setSession({ request, status: 'live', stream })
        }
      } catch (error) {
        if (abort.signal.aborted) return
        metricsRef.current.lastError = error.message
        if (inference?.mode !== 'worker') {
          fail('Hand tracking stopped. Try starting the camera again.')
          return
        }
        inference.close()
        try {
          const fallback = await createMainInference()
          if (abort.signal.aborted) fallback.close()
          else {
            inference = fallback
            metricsRef.current.mode = fallback.mode
            metricsRef.current.inference = {}
          }
        } catch {
          if (!abort.signal.aborted) fail('Hand tracking stopped. Try starting the camera again.')
        }
      } finally {
        busy = false
      }
    }

    async function start() {
      if (cancelled) return
      if (!navigator.mediaDevices?.getUserMedia) {
        fail('Camera access requires localhost or a secure HTTPS connection.')
        return
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia(CAMERA_SETTINGS)
        if (cancelled) return release()
        stream.getVideoTracks().forEach((track) => {
          track.addEventListener('ended', () => {
            if (!cancelled && stream) fail('Camera disconnected. Reconnect it and try again.')
          }, { once: true })
        })
        video.srcObject = stream
        await video.play()
        if (cancelled || !stream) return
      } catch (error) {
        if (!cancelled) fail(cameraError(error))
        return
      }

      setSession({ request, status: 'loading', stream })
      try {
        let backend
        try {
          backend = await createWorkerInference(abort.signal)
        } catch {
          if (abort.signal.aborted) return
          backend = await createMainInference()
        }
        if (abort.signal.aborted) {
          backend.close()
          return
        }
        inference = backend
        metricsRef.current.mode = backend.mode
        scheduleFrame()
      } catch {
        if (!cancelled && stream) fail('MediaPipe could not start. Check your connection and try again.')
      }
    }

    // Serialize startup, including a pending permission dialog. The first
    // StrictMode setup is cancelled before this queued callback can open a camera.
    startup.current = startup.current.then(start)
    return () => {
      cancelled = true
      release()
    }
  }, [request, videoRef])

  const current = session?.request === request ? session : null
  const status = request ? (current?.status || 'starting') : 'off'
  return { handsRef, routedRef, bodyRef, metricsRef, demoTrackingRef, recordRender, status, stream: current?.stream, message: current?.message }
}
