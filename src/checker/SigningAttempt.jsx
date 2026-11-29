import { useEffect, useRef, useState } from 'react'
import { Check, Camera, Eye, Sparkles } from 'lucide-react'
import { CountUp, PillButton } from '../components/ui.jsx'
import { useCameraSession } from '../CameraSession.jsx'
import PracticeHands from '../PracticeHands.jsx'
import { recordMiraAttempt, useMira } from '../state/mira.js'
import { activity, liveFrame, SAMPLE_MS, SIGNING_SPACE_BOTTOM } from './features.js'
import './signing.css'

const STILL_MS = 400
const MAX_MS = 5000
const MIN_MS = 430
const MOTION = .042
const NEXT_MS = 1200
const REARM_MS = 1350
const SETTINGS_KEY = 'vaani:dominant-hand'
const references = new Map()

function fetchReference(id) {
  if (!references.has(id)) {
    references.set(id, fetch(`${import.meta.env.BASE_URL}signs/checker/${id}.json`).then(response => {
      if (!response.ok) throw new Error('Reference unavailable')
      return response.json()
    }).catch(error => { references.delete(id); throw error }))
  }
  return references.get(id)
}

export function preloadTemplates(ids) {
  for (const id of new Set(ids)) fetchReference(id).catch(() => {})
}

function useDominant() {
  const [side, setSide] = useState(() => {
    try { return localStorage.getItem(SETTINGS_KEY) === 'left' ? 'left' : 'right' } catch { return 'right' }
  })
  return [side, value => {
    setSide(value)
    try { localStorage.setItem(SETTINGS_KEY, value) } catch { /* still usable without storage */ }
  }]
}

function Trace({ result }) {
  const path = (points, mirror = false) => points?.map(([x,y],i) =>
    `${i ? 'L' : 'M'} ${70 + x * (mirror ? -34 : 34)} ${35 + y * 33}`).join(' ')
  return <svg viewBox="0 0 140 100" role="img" aria-label="Your wrist path in teal and the reference in navy">
    <path d={path(result.reference)} fill="none" stroke="#261f55" strokeWidth="1.6" />
    <path d={path(result.path, result.mirrored)} fill="none" stroke="#22a89a" strokeWidth="1.6" />
  </svg>
}

export default function SigningAttempt({ signId, auto = true, onVerdict, onAdvance, onState, onWatch, onSkip }) {
  const tracking = useCameraSession()
  const callbacks = useRef({ onVerdict, onAdvance })
  callbacks.current = { onVerdict, onAdvance }
  const [dominant, setDominant] = useDominant()
  const [reference, setReference] = useState(null)
  const [referenceError, setReferenceError] = useState(false)
  const [state, setState] = useState('ready')
  const [failure, setFailure] = useState(0)
  const [result, setResult] = useState(null)
  const [earnedXP, setEarnedXP] = useState(0)
  const [debug, setDebug] = useState(false)
  const [visibility, setVisibility] = useState(false)
  const [revision, restart] = useState(0)
  const latest = useRef(null)
  const signMisses = useRef(0)
  const { status, routedRef, bodyRef } = tracking
  const preview = useRef(null)

  useEffect(() => { onState?.(state) }, [state, onState])

  useEffect(() => {
    if (!tracking.stream) return
    const video = preview.current
    video.srcObject = tracking.stream
    video.play().catch(() => {})
    return () => { video.srcObject = null }
  }, [tracking.stream])

  useEffect(() => {
    let alive = true
    fetchReference(signId).then(value => { if (alive) setReference(value) })
      .catch(() => { if (alive) setReferenceError(true) })
    return () => { alive = false }
  }, [signId])

  // Reuse an open camera between steps. Permission failures stay actionable.
  useEffect(() => {
    if (auto && status === 'off') tracking.startCamera()
    // The component is keyed to this exercise, so this runs only on entry.
  }, [])

  useEffect(() => {
    if (!import.meta.env.DEV) return
    function toggle(event) {
      if (event.key.toLowerCase() === 'd' && !event.repeat && !event.metaKey && !event.ctrlKey &&
          !event.target.closest?.('input,textarea,select,[contenteditable]')) setDebug(value => !value)
    }
    window.addEventListener('keydown',toggle)
    return () => window.removeEventListener('keydown',toggle)
  }, [])

  useEffect(() => {
    if (status !== 'live' || !reference) return
    let worker, alive = true, pending = false
    let previous = null, started = null, lastMovement = 0, lastGood = 0, rearmUntil = 0
    let frames = [], timer, watchdog
    let lastStamp = -Infinity
    function finish(verdict) {
      if (!alive || !pending) return
      clearTimeout(watchdog)
      pending = false
      if (verdict.unavailable) {
        setState('unavailable')
        clearInterval(sample)
        return
      }
      const passed = verdict.passed
      setResult(verdict)
      if (!passed) setFailure(++signMisses.current)
      recordMiraAttempt(signId, passed, verdict.tip, location.pathname)
      setEarnedXP(callbacks.current.onVerdict?.(verdict, signMisses.current) ?? 0)
      setState(passed ? 'success' : 'fail')
      if (passed) {
        clearInterval(sample)
        timer = window.setTimeout(() => callbacks.current.onAdvance?.(), NEXT_MS)
      } else {
        rearmUntil = performance.now() + REARM_MS
      }
    }
    function judge() {
      pending = true
      setState('checking')
      latest.current = { sign: signId, dominant, frames }
      try {
        worker ??= new Worker(new URL('./evaluate.worker.js', import.meta.url), { type: 'module' })
        worker.onmessage = event => finish(event.data)
        worker.onerror = () => finish({ unavailable: true })
        worker.postMessage({ frames, dominant, reference })
        watchdog = window.setTimeout(() => finish({ unavailable: true }), 3000)
      } catch {
        finish({ unavailable: true })
      }
      frames = []
      started = previous = null
    }
    function tick() {
      const now = performance.now()
      if (pending || now < rearmUntil || document.hidden) return
      if (rearmUntil) {
        if (signMisses.current >= 3) return
        rearmUntil = 0
        previous = null
        setState('ready')
      }
      const body = bodyRef.current
      const fresh = body && !body.error && now - body.receivedMs < 200
      const row = fresh ? liveFrame(routedRef.current, body, body.aspect, now) : null
      const tracked = Boolean(row && Object.keys(row).length)
      setVisibility(tracked)
      if (body?.error) {
        setState('unavailable')
        clearInterval(sample)
        return
      }
      const stamp = body?.receivedMs ?? 0
      if (tracked && stamp !== lastStamp) {
        lastStamp = stamp
        const amount = activity(previous, row)
        if (started === null) {
          const raised = Object.values(row).some(hand => hand.location[1] < SIGNING_SPACE_BOTTOM)
          if (raised && amount > MOTION) {
            useMira.getState().dismiss()
            started = lastMovement = now
            frames = [previous, row].filter(Boolean)
            setState('tracking')
          }
        } else {
          frames.push(row)
          if (amount > MOTION * .8) lastMovement = now
        }
        previous = row
        lastGood = now
      }
      if (started !== null && (now - started >= MAX_MS || (now - started > MIN_MS &&
        (now - lastMovement >= STILL_MS || now - lastGood >= 250)))) judge()
    }
    const sample = window.setInterval(tick, SAMPLE_MS)
    return () => { alive = false; clearInterval(sample); clearTimeout(timer); clearTimeout(watchdog); worker?.terminate() }
  }, [status, reference, revision, dominant, signId, bodyRef, routedRef])

  const showCoach = state === 'fail' && failure >= 3
  const tip = state === 'fail' || (state === 'ready' && failure > 0) ? result?.tip : null
  const headline = status !== 'live' ? 'Get ready' : {
    ready: 'Get ready', tracking: 'Tracking', checking: 'Checking your sign', success: 'Great job!', fail: 'Keep going',
    unavailable: 'Sign checker unavailable',
  }[state]
  function saveAttempt() {
    if (!latest.current) return
    const url = URL.createObjectURL(new Blob([JSON.stringify(latest.current)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `vaani-attempt-${signId}.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <div className="signing-attempt" data-state={state} data-signing={state === 'tracking'}>
    <div className="signing-stage" data-tracking={state === 'tracking'} data-hand-nav-ignore>
      <PracticeHands tracking={tracking} />
      <video ref={preview} className="signing-webcam" hidden={!tracking.stream} muted playsInline aria-label="Mirrored webcam preview" />
      <div className="signing-indicator" role="status">
        {state === 'success' ? <Check size={18} /> : <i data-visible={visibility} />}{headline}
      </div>
      {state === 'success' && <div className="signing-award" role="status">
        <Sparkles size={18} aria-hidden="true" /> +<CountUp value={earnedXP} /> XP
      </div>}
    </div>
    <div className="signing-feedback">
      {tip && <p role="status">{tip}</p>}
      {status === 'off' || status === 'error' ? <PillButton variant="primary" onClick={tracking.startCamera}>
        <Camera size={17} />Enable camera
      </PillButton> : status !== 'live' ? <p>Starting the camera…</p> : null}
      {tracking.message && <p role="alert">{tracking.message}</p>}
      {referenceError && <p role="alert">The reference could not be loaded.</p>}
      {state === 'unavailable' && <p role="alert">The checker couldn’t start. You can still watch the reference.</p>}
      {state === 'ready' && status === 'live' && <p>{visibility ? 'Raise your hand and begin the sign.' : 'Bring your shoulders and hand into view.'}</p>}
      {(showCoach || referenceError || state === 'unavailable' || status === 'error') && <div className="signing-actions">
        {onWatch && <PillButton onClick={() => { useMira.getState().dismiss(); onWatch() }}><Eye size={17} />Watch it again</PillButton>}
        {onSkip && <button type="button" className="signing-skip" onClick={onSkip}>Skip for now</button>}
        {!onWatch && showCoach && <PillButton onClick={() => { signMisses.current = 0; setFailure(0); setState('ready'); restart(value => value+1) }}>Resume practice</PillButton>}
      </div>}
    </div>
    {state !== 'tracking' && state !== 'checking' && state !== 'success' && <label className="signing-dominant">
      Dominant hand <select value={dominant} onChange={event => setDominant(event.target.value)}>
        <option value="right">Right</option><option value="left">Left</option>
      </select>
    </label>}
    {debug && <aside className="signing-debug">
      {result?.scores && <>
        <Trace result={result} />
        <p>{Object.entries(result.scores).map(([key,value]) => `${key} ${value.toFixed(1)}`).join(' · ')}<br />
          Take {result.take} · DTW {result.cost.toFixed(3)} · threshold {result.threshold}</p>
      </>}
      <PillButton disabled={!latest.current} onClick={saveAttempt}>Save my attempt</PillButton>
    </aside>}
  </div>
}
