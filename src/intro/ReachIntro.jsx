import { Component, useCallback, useEffect, useRef, useState } from 'react'
import { motion, useIsPresent, useReducedMotion } from 'framer-motion'
import { ArrowRight, Camera } from 'lucide-react'
import { CINEMATIC_EASE, GlassCard, PillButton } from '../components/ui.jsx'
import { useHandTracking } from '../useHandTracking.js'
import ReachScene from './ReachScene.jsx'
import './reach.css'

const LINES = ['Some conversations', 'start with', 'hands']
const TRANSITION_MS = 940

class SceneBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onUnavailable() }
  render() { return this.state.failed ? null : this.props.children }
}

export default function ReachIntro({ onContinue }) {
  const [request, setRequest] = useState(null)
  const [connected, setConnected] = useState(false)
  const [available, setAvailable] = useState(true)
  const video = useRef(null)
  const touched = useRef(false)
  const reduced = useReducedMotion()
  const present = useIsPresent()
  const tracking = useHandTracking(video, present ? request : null)
  const live = tracking.status === 'live'
  const loading = tracking.status === 'loading' || tracking.status === 'starting'
  const continueRef = useRef(onContinue)
  continueRef.current = onContinue
  const showUnavailable = useCallback(() => {
    setAvailable(false)
    setRequest(null)
  }, [])

  useEffect(() => {
    if (!connected || !present) return
    const timer = window.setTimeout(() => {
      setRequest(null)
      continueRef.current()
    }, reduced ? 160 : TRANSITION_MS)
    return () => window.clearTimeout(timer)
  }, [connected, present, reduced])

  function connect() {
    if (touched.current) return
    touched.current = true
    setConnected(true)
  }

  const prompt = connected ? 'You made contact.' :
    live ? 'Reach toward the light with your index finger.' :
    loading ? 'Getting the camera ready…' :
    !available ? 'The 3D scene is unavailable here. You can still start learning.' :
    tracking.message ?? 'Turn on your camera and reach toward the teacher’s hand.'

  return <main className="reach-intro" data-connected={connected}>
    <div className="reach-compose">
      <div className="reach-copy">
        <p className="mono-label reach-kicker">Reach out</p>
        <h1 className="reach-title" aria-label="Some conversations start with hands">
          {LINES.map((line, i) => <motion.span key={line} aria-hidden="true"
            initial={reduced ? false : { opacity: 0, y: 22, filter: 'blur(16px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            transition={{ duration: .72, delay: .09 + .11 * i, ease: CINEMATIC_EASE }}>{line}</motion.span>)}
        </h1>
      </div>

      <SceneBoundary onUnavailable={showUnavailable}>
        <ReachScene handsRef={tracking.handsRef} active={live && present} connected={connected}
          reduced={reduced} onTouch={connect} />
      </SceneBoundary>
      <video className="reach-video" ref={video} muted playsInline aria-hidden="true" />

      <GlassCard as="section" className="reach-prompt" aria-label="Camera invitation">
        <p role="status">{prompt}</p>
        <div className="reach-actions">
          {available && !live && !connected && <PillButton variant="primary" disabled={loading} onClick={() => setRequest(Symbol('intro camera'))}>
            <Camera size={21} aria-hidden="true" /> {tracking.status === 'error' ? 'Try camera again' : 'Enable camera'}
          </PillButton>}
          <PillButton href="/learn" onClick={event => {
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
            event.preventDefault()
            setRequest(null)
            onContinue()
          }}>Continue without camera <ArrowRight size={20} aria-hidden="true" /></PillButton>
        </div>
      </GlassCard>
    </div>
  </main>
}
