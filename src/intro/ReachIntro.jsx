import { Component, useEffect, useRef, useState } from 'react'
import { motion, useIsPresent, useReducedMotion } from 'framer-motion'
import { Camera, MousePointer2 } from 'lucide-react'
import { CINEMATIC_EASE, GlassCard, PillButton } from '../components/ui.jsx'
import { useCameraSession } from '../CameraSession.jsx'
import { useMira } from '../state/mira.js'
import ReachEffects from './ReachEffects.jsx'
import ReachScene from './ReachScene.jsx'
import { REACH_SEEN, TOUCH_SEQUENCE_MS } from './reachGeometry.js'
import './reach.css'

const LINES = ['Some conversations', 'start with', 'hands']

class SceneBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onUnavailable() }
  render() { return this.state.failed ? null : this.props.children }
}

function seenIntro() {
  try { return localStorage.getItem(REACH_SEEN) === '1' } catch { return false }
}

export default function ReachIntro({ onContinue }) {
  const [connected, setConnected] = useState(false)
  const [available, setAvailable] = useState(true)
  const [seen] = useState(seenIntro)
  const [input, setInput] = useState('cursor')
  const [cursorReady, setCursorReady] = useState(false)
  const stage = useRef(null)
  const pointer = useRef(null)
  const effects = useRef({ proximity: 0, hand: null })
  const start = useRef(performance.now())
  const touched = useRef(false)
  const reduced = useReducedMotion()
  const present = useIsPresent()
  const tracking = useCameraSession()
  const { releasePageCamera } = tracking
  const live = available && input === 'camera' && tracking.status === 'live'
  const loading = input === 'camera' && (tracking.status === 'loading' || tracking.status === 'starting')
  const continueRef = useRef(onContinue)
  continueRef.current = onContinue

  useEffect(() => { if (!seen) useMira.getState().show('wave', '/') }, [seen])

  useEffect(() => {
    if (!connected || !present) return
    const timer = window.setTimeout(() => {
      releasePageCamera()
      continueRef.current()
    }, reduced ? 330 : TOUCH_SEQUENCE_MS)
    return () => window.clearTimeout(timer)
  }, [connected, present, reduced, releasePageCamera])

  function connect() {
    if (touched.current || !present) return
    touched.current = true
    try { localStorage.setItem(REACH_SEEN, '1') } catch { /* The intro can proceed without storage. */ }
    useMira.getState().dismiss()
    setConnected(true)
  }

  function movePointer(event) {
    if (live || connected || (event.pointerType !== 'mouse' && !event.buttons && event.type !== 'pointerdown')) return
    if (event.target.closest('button, a') && !event.target.closest('.reach-target')) {
      pointer.current = null
      return
    }
    const rect = stage.current.getBoundingClientRect()
    pointer.current = {
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
    }
  }

  function useCursor() {
    setInput('cursor')
    setCursorReady(true)
    releasePageCamera()
  }

  const status = connected ? 'You made contact.' :
    live ? 'Move your index finger toward the light.' :
      loading ? 'Getting the camera ready…' :
        input === 'camera' && tracking.message ? tracking.message :
          cursorReady ? 'Move your cursor or drag toward the light.' : null

  return <main className="reach-intro" data-connected={connected} data-seen={seen} data-camera={live} data-cursor={cursorReady}
    onPointerMove={movePointer} onPointerDown={movePointer} onPointerLeave={() => { pointer.current = null }}
    onPointerCancel={() => { pointer.current = null }}>
    <div className="reach-compose">
      <div className="reach-copy">
        <p className="mono-label reach-kicker">Every hand has a voice</p>
        <h1 className="reach-title" aria-label="Some conversations start with hands">
          {LINES.map((line, i) => <motion.span key={line} aria-hidden="true"
            initial={reduced ? false : { opacity: 0, y: 22, filter: 'blur(16px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            transition={{ duration: .72, delay: .09 + .11 * i, ease: CINEMATIC_EASE }}>{line}</motion.span>)}
        </h1>
      </div>

      <div className="reach-visual" ref={stage}>
        <div className="reach-aura" />
        <div className="reach-view" aria-hidden="true">
          <SceneBoundary onUnavailable={() => { setAvailable(false); useCursor() }}>
            <ReachScene {...{ start, effects, connected, reduced }} handsRef={tracking.handsRef} active={live && present} />
          </SceneBoundary>
          <div className="reach-forearm-mist" />
        </div>
        <ReachEffects {...{ start, stage, pointer, effects, connected, reduced }} camera={live} cursorMode={cursorReady} onTouch={connect} />
      </div>

      <div className="reach-prompt">
        <GlassCard as="section" className="reach-actions" aria-label="Intro controls">
          {available && !live && <PillButton variant="primary" disabled={loading || connected} onClick={() => {
            setInput('camera')
            pointer.current = null
            tracking.startCamera()
          }}>
            <Camera size={19} aria-hidden="true" /> {loading ? 'Starting…' : tracking.status === 'error' ? 'Try camera again' : 'Use your hand'}
          </PillButton>}
          <PillButton disabled={connected} aria-pressed={cursorReady && !live} onClick={useCursor}>
            <MousePointer2 size={18} aria-hidden="true" /> Use your cursor
          </PillButton>
        </GlassCard>
        <p role="status" className="reach-status">{status}</p>
      </div>
    </div>
  </main>
}
