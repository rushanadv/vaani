import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { X } from 'lucide-react'
import { useMira } from '../state/mira.js'
import './mira.css'

const MiraModel = lazy(() => import('./MiraModel.jsx'))
const ASSETS = `${import.meta.env.BASE_URL}mascot/`
const DISPLAY_MS = 3800
const media = new Map()

function exists(name) {
  if (!media.has(name)) {
    media.set(name, fetch(ASSETS + name, { method: 'HEAD' })
      .then(response => response.ok && !response.headers.get('content-type')?.includes('text/html'))
      .catch(() => false))
  }
  return media.get(name)
}

class VisualBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? null : this.props.children }
}

function MiraVisual({ gesture, reduced }) {
  const [format, setFormat] = useState(null)
  const [resting, setResting] = useState(false)
  const video = useRef(null)
  const file = `${resting ? 'idle' : gesture}.webm`

  useEffect(() => {
    let disposed = false
    async function pick() {
      const playable = document.createElement('video').canPlayType('video/webm; codecs="vp9"')
      const candidate = playable && await exists(file) ? 'video' : await exists('mira.glb') ? 'model' : null
      if (!disposed) setFormat(candidate)
    }
    pick()
    return () => { disposed = true }
  }, [file])

  useEffect(() => {
    const clip = video.current
    if (!clip) return
    const sync = () => {
      if (reduced || document.hidden) clip.pause()
      else clip.play().catch(() => {})
    }
    document.addEventListener('visibilitychange', sync)
    sync()
    return () => { document.removeEventListener('visibilitychange', sync); clip.pause() }
  }, [file, format, reduced])

  if (format === 'video') return <video ref={video} src={ASSETS + file} muted loop={resting} playsInline preload="auto"
    aria-hidden="true"
    onEnded={() => { exists('idle.webm').then(available => { if (available) setResting(true) }) }}
    onError={() => { exists('mira.glb').then(available => setFormat(available ? 'model' : null)) }} />
  if (format === 'model') return <VisualBoundary><Suspense fallback={null}>
    <MiraModel src={ASSETS + 'mira.glb'} {...{ gesture, reduced }} />
  </Suspense></VisualBoundary>
  return null
}

function TypedLine({ message, reduced }) {
  const line = useRef(null)
  useEffect(() => {
    if (reduced) {
      line.current.textContent = message
      return
    }
    const characters = Array.from(message)
    let count = 0
    line.current.textContent = ''
    const timer = window.setInterval(() => {
      line.current.textContent = characters.slice(0, ++count).join('')
      if (count === characters.length) window.clearInterval(timer)
    }, 23)
    return () => window.clearInterval(timer)
  }, [message, reduced])

  return <span className="mira-line" aria-hidden="true">
    <span className="mira-measure">{message}</span>
    <span className="mira-typed" ref={line} />
  </span>
}

function Moment({ event, reduced, dismiss }) {
  useEffect(() => {
    const timer = window.setTimeout(() => dismiss(event), DISPLAY_MS)
    return () => window.clearTimeout(timer)
  }, [dismiss, event])

  return <motion.aside className="mira" data-gesture={event.gesture} aria-label="Mira the guide"
    initial={reduced ? false : { opacity: 0, y: 15 }}
    animate={{ opacity: 1, y: 0 }}
    exit={reduced ? undefined : { opacity: 0, y: 7, transition: { duration: .18 } }}
    transition={{ duration: reduced ? 0 : .42, ease: [.22, 1, .36, 1] }}>
    <div className="mira-character" aria-hidden="true"><MiraVisual gesture={event.gesture} reduced={reduced} /></div>
    <span className="mira-announcement" role="status">{event.message}</span>
    <button className="mira-bubble" type="button" aria-label="Dismiss Mira" onClick={() => dismiss(event)}>
      <span className="mira-name">Mira</span>
      <TypedLine message={event.message} reduced={reduced} />
      <X className="mira-close" size={15} aria-hidden="true" />
    </button>
  </motion.aside>
}

export default function Mira({ path }) {
  const event = useMira(state => state.event)
  const enabled = useMira(state => state.enabled)
  const dismiss = useMira(state => state.dismiss)
  const reduced = useReducedMotion()
  useEffect(() => {
    if (event && event.route !== path) dismiss(event)
  }, [event, path, dismiss])

  return createPortal(<AnimatePresence>{enabled && event?.route === path &&
    <Moment key={event.id} event={event} {...{ reduced, dismiss }} />}
  </AnimatePresence>, document.body)
}
