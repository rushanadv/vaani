import { HOLD_MS } from './handIdentity.js'
import { FINGERS } from './practiceTracking.js'
import { useEffect, useRef, useState } from 'react'

const DEBUG_REFRESH_MS = 150
const CAMERA_STATUS = {
  off: 'Camera off',
  starting: 'Starting camera…',
  loading: 'Loading tracker…',
  live: 'Camera live',
  error: 'Camera unavailable',
}

export function TrackingDebug({ handsRef, metricsRef, status }) {
  const fps = useRef(null)
  const left = useRef(null)
  const right = useRef(null)
  const raw = useRef(null)

  useEffect(() => {
    function update() {
      const { render, inference, latency, mode } = metricsRef.current
      const number = (value) => value === undefined ? '—' : value.toFixed(1)
      fps.current.textContent = `${number(render.fps)} render FPS · ${number(inference.fps)} inference FPS · ${number(inference.meanMs)} ms infer · ${number(latency?.meanMs)} ms latency${mode ? ` · ${mode}` : ''}`
      const hands = handsRef.current
      const now = performance.now()
      for (const [label, element] of [['Left', left.current], ['Right', right.current]]) {
        const track = hands[label]
        element.dataset.detected = String(Boolean(track?.detected && now - track.receivedMs <= HOLD_MS))
        element.title = track?.detected ? 'Hand detected' : 'Hand not detected'
        element.setAttribute('aria-label', `${label} hand: ${element.title}`)
      }
      if (raw.current) {
        const detections = metricsRef.current.raw ?? []
        const routing = ['Left', 'Right'].map((side) => {
          const track = hands[side]
          if (!track) return `${side} · awaiting first pose`
          const source = track.rawSide ?? 'Unknown'
          const age = Math.max(0, Math.round(now - track.receivedMs))
          const segments = track.fingerQuality.map((value, i) => `${FINGERS[i]} ${Math.round(value * 100)}%`).join(' · ')
          return `${source} → ${side} · ${age} ms ago\n  ${segments}`
        }).join('\n')
        raw.current.textContent = `Raw ${detections.length} · ${detections.join(', ') || '—'}\n${routing}`
      }
    }
    update()
    const timer = window.setInterval(update, DEBUG_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [metricsRef, handsRef, status])

  return (
    <aside className="tracking-debug" aria-label="Tracking debug">
      <div className="debug-title" title="Finger percentages reflect valid landmark segments. MediaPipe provides a confidence score for the hand, not each finger.">Tracking · finger quality</div>
      <div className="debug-values">

        <span className="hand-readout" ref={left}>Left</span>
        <span className="hand-readout" ref={right}>Right</span>
      </div>
      <p className="tracking-raw" ref={fps} aria-label="Render and inference timing" />
      <pre className="tracking-raw" ref={raw} aria-label="Hand labels and finger tracking quality" />
    </aside>
  )
}

export function CameraPanel({ stream, status, message, onToggle, debug, handsRef, onCalibrate }) {
  const videoRef = useRef(null)
  const [rawPreview, setRawPreview] = useState(false)
  const active = status === 'starting' || status === 'loading' || status === 'live'
  const showVideo = status === 'loading' || status === 'live'
  const buttonText = active ? 'Stop camera' : status === 'error' ? 'Try again' : 'Start camera'

  useEffect(() => {
    if (!stream) return
    const video = videoRef.current
    video.srcObject = stream
    video.play().catch(() => {})
    return () => { video.srcObject = null }
  }, [stream])

  return (
    <aside className="camera-panel" aria-label="Webcam">
      {message && <p className="camera-error" role="alert">{message}</p>}
      <div className="camera-preview">
        <video ref={videoRef} data-mirrored={!rawPreview} className={showVideo ? 'is-visible' : ''} muted playsInline aria-label={rawPreview ? "Raw webcam preview" : "Mirrored webcam preview"} />
        {debug && showVideo && <LandmarkOverlay videoRef={videoRef} handsRef={handsRef} mirrored={!rawPreview} />}
        {!showVideo && <span className="camera-icon" aria-hidden="true" />}
      </div>
      {import.meta.env.DEV && showVideo && (
        <button className="camera-toggle preview-toggle" data-active="true" aria-pressed={rawPreview}
          onClick={() => setRawPreview((raw) => !raw)}>
          {rawPreview ? 'Raw preview' : 'Selfie preview'}
        </button>
      )}
      {status === 'live' && onCalibrate && <button className="camera-toggle preview-toggle" onClick={onCalibrate}>Calibrate</button>}
      <div className="camera-toolbar">
        <span className="camera-status" data-live={status === 'live'} role="status">{CAMERA_STATUS[status]}</span>
        <button className="camera-toggle" data-active={active} onClick={onToggle}>{buttonText}</button>
      </div>
    </aside>
  )
}


function LandmarkOverlay({ videoRef, handsRef, mirrored }) {
  const canvas = useRef(null)
  useEffect(() => {
    const context = canvas.current.getContext('2d')
    let id
    function draw(now) {
      id = requestAnimationFrame(draw)
      const video = videoRef.current
      if (!video?.videoWidth) return
      const { width, height } = canvas.current
      const ratio = Math.min(width / video.videoWidth, height / video.videoHeight)
      const fitW = video.videoWidth * ratio, fitH = video.videoHeight * ratio
      context.clearRect(0, 0, width, height)
      for (const track of Object.values(handsRef.current)) {
        if (now - track.receivedMs > HOLD_MS) continue
        context.fillStyle = track.side === 'Left' ? '#92f8c8' : '#ffbc81'
        for (const point of track.imageLandmarks) {
          context.beginPath()
          context.arc((width - fitW) / 2 + point.x * fitW, (height - fitH) / 2 + point.y * fitH, 2.7, 0, Math.PI * 2)
          context.fill()
        }
      }
    }
    const observer = new ResizeObserver(([entry]) => {
      canvas.current.width = Math.max(1, Math.round(entry.contentRect.width))
      canvas.current.height = Math.max(1, Math.round(entry.contentRect.height))
    })
    observer.observe(canvas.current)
    id = requestAnimationFrame(draw)
    return () => { observer.disconnect(); cancelAnimationFrame(id) }
  }, [videoRef, handsRef])
  return <canvas ref={canvas} className="camera-landmarks" data-mirrored={mirrored} aria-hidden="true" />
}
