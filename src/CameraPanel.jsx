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
      const { render, inference, mode } = metricsRef.current
      const number = (value) => value === undefined ? '—' : value.toFixed(1)
      fps.current.textContent = `${number(render.fps)} render FPS · ${number(inference.fps)} inference FPS · ${number(inference.meanMs)} ms${mode ? ` · ${mode}` : ''}`
      const hands = handsRef.current
      const now = performance.now()
      for (const [label, element] of [['Left', left.current], ['Right', right.current]]) {
        const track = hands[label]
        element.dataset.detected = String(Boolean(track?.detected))
        element.title = track?.detected ? 'Hand detected' : 'Hand not detected'
        element.setAttribute('aria-label', `${label} hand: ${element.title}`)
      }
      if (raw.current) {
        const detections = metricsRef.current.raw ?? []
        const routing = ['Left', 'Right'].map((side) => {
          const track = hands[side]
          if (!track) return `${side} · awaiting first pose`
          const source = track.rawSide ?? 'Unknown'
          const { accepted, validAt, opacity, sampleMs } = track.poseStatus ?? {}
          const age = validAt == null ? 'never' : Math.round(now - validAt) + ' ms ago'
          return `${track.detected ? source : '—'} → ${side} · ${track.detected && sampleMs !== track.lastSeenMs ? 'pending' : accepted ? 'accepted' : 'no pose'}\n  Last valid ${age} · opacity ${(opacity ?? 1).toFixed(2)}`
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
      <div className="debug-title">Tracking</div>
      <div className="debug-values">

        <span className="hand-readout" ref={left}>Left</span>
        <span className="hand-readout" ref={right}>Right</span>
      </div>
      <p className="tracking-raw" ref={fps} aria-label="Render and inference timing" />
      {import.meta.env.DEV && <pre className="tracking-raw" ref={raw} aria-label="Raw label, resolved hand and time since detection" />}
    </aside>
  )
}

export function CameraPanel({ videoRef, status, message, onToggle }) {
  const [rawPreview, setRawPreview] = useState(false)
  const active = status === 'starting' || status === 'loading' || status === 'live'
  const showVideo = status === 'loading' || status === 'live'
  const buttonText = active ? 'Stop camera' : status === 'error' ? 'Try again' : 'Start camera'

  return (
    <aside className="camera-panel" aria-label="Webcam">
      {message && <p className="camera-error" role="alert">{message}</p>}
      <div className="camera-preview">
        <video ref={videoRef} data-mirrored={!rawPreview} className={showVideo ? 'is-visible' : ''} muted playsInline aria-label={rawPreview ? "Raw webcam preview" : "Mirrored webcam preview"} />
        {!showVideo && <span className="camera-icon" aria-hidden="true" />}
      </div>
      {import.meta.env.DEV && showVideo && (
        <button className="camera-toggle preview-toggle" data-active="true" aria-pressed={rawPreview}
          onClick={() => setRawPreview((raw) => !raw)}>
          {rawPreview ? 'Raw preview' : 'Selfie preview'}
        </button>
      )}
      <div className="camera-toolbar">
        <span className="camera-status" data-live={status === 'live'} role="status">{CAMERA_STATUS[status]}</span>
        <button className="camera-toggle" data-active={active} onClick={onToggle}>{buttonText}</button>
      </div>
    </aside>
  )
}
