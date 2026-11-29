import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Camera, CircleCheck, FlipHorizontal2, Play, RotateCcw, ScanLine, Sparkles } from 'lucide-react'
import { CameraPanel, TrackingDebug } from './CameraPanel.jsx'
import { useCameraSession } from './CameraSession.jsx'
import { CountUp, GlassCard, PillButton, SectionTitle } from './components/ui.jsx'
import { signs } from './data/curriculum.js'
import { useSignData } from './learn/SignPreview.jsx'
import LightHandStage from './LightHandStage.jsx'
import { scorePractice } from './practiceScore.js'
import { useProgress } from './state/progress.js'
import { recordMiraAttempt, useMira } from './state/mira.js'
import './styles/light-practice.css'

const TeacherReplay = lazy(() => import('./learn/TeacherReplay.jsx'))
const SIGN_IDS = Object.keys(signs)
const COUNTDOWN_MS = 3000
const SUCCESS_MS = 1500
const SCORE_TICK_MS = 110
const MIN_ATTEMPT_MS = 4800
const MATCH_THRESHOLD = .73
const MIN_SCORE_SAMPLES = 8
const MIN_MOTION = .08

const STATE_LABELS = {
  idle: 'Ready to practice', ready: 'Get ready', tracking: 'Tracking', success: 'Great job', retry: 'Try again',
}

function checkerTip(scores, samples, motion) {
  if (samples < MIN_SCORE_SAMPLES) return 'Keep your signing hand in view.'
  if (scores.handshape < .65) return 'Match the finger shape in the reference.'
  if (scores.location < .65) return 'Start with your hand where the teacher starts.'
  if (scores.movement < .68 || motion < MIN_MOTION) return 'Follow the movement in the reference.'
  return 'Watch the reference again and take it at your pace.'
}

function Celebration({ word, xp }) {
  return <div className="light-celebration">
    <div className="light-ripple" aria-hidden="true" />
    <div className="light-confetti" aria-hidden="true">
      {Array.from({ length: 18 }, (_, i) => <i key={i} style={{ '--angle': `${i * 20}deg`, '--delay': `${i % 4 * 25}ms` }} />)}
    </div>
    <div className="light-award">
      <strong>{word}</strong>
      <span><Sparkles size={13} aria-hidden="true" /> +<CountUp value={xp} /> XP</span>
    </div>
  </div>
}

export default function PracticeStudio({ onBack, context }) {
  const [signId, setSign] = useState(context?.signId ?? SIGN_IDS[0])
  const [speed, setSpeed] = useState(1)
  const [mirrored, setMirrored] = useState(false)
  const [attempt, setAttempt] = useState('idle')
  const [countdown, setCountdown] = useState(3)
  const [scores, setScores] = useState(null)
  const [retryTip, setRetryTip] = useState('')
  const [earnedXP, setEarnedXP] = useState(0)
  const [debug, setDebug] = useState(false)
  const reference = useRef(null)
  const missed = useRef(false)
  const successAction = useRef(null)
  const sign = signs[signId]
  const recording = useSignData(sign.dataUrl)
  const tracking = useCameraSession()
  const active = ['starting', 'loading', 'live'].includes(tracking.status)
  const busy = attempt === 'ready' || attempt === 'tracking' || attempt === 'success'

  useEffect(() => {
    if (tracking.status !== 'live' || attempt !== 'ready') return
    const start = performance.now()
    const timer = window.setInterval(() => {
      const remaining = COUNTDOWN_MS - (performance.now() - start)
      setCountdown(Math.max(0, Math.ceil(remaining / 1000)))
      if (remaining > 0) return
      window.clearInterval(timer)
      if (reference.current) {
        reference.current.currentTime = 0
        reference.current.play().catch(() => {})
      }
      setAttempt('tracking')
    }, 65)
    return () => window.clearInterval(timer)
  }, [attempt, tracking.status])

  useEffect(() => {
    if (attempt !== 'tracking' || !recording?.data || tracking.status !== 'live') return
    const started = performance.now()
    const duration = Math.max(MIN_ATTEMPT_MS, recording.data.duration / speed * 2000)
    let lastScored = -Infinity
    const totals = { total: 0, handshape: 0, location: 0, movement: 0 }
    let count = 0, motion = 0, lastValid = -Infinity
    let samples = []
    const timer = window.setInterval(() => {
      const now = performance.now()
      const tracks = tracking.handsRef.current
      const fresh = Object.entries(tracks).filter(([, hand]) => hand.detected && now - hand.receivedMs < 300)
      const stamp = Math.max(-Infinity, ...fresh.map(([, hand]) => hand.lastSeenMs))
      if (stamp > lastScored) {
        lastScored = stamp
        const poses = Object.fromEntries(fresh)
        const wrists = Object.fromEntries(fresh.map(([side, hand]) => [side, hand.imageLandmarks[0]]))
        samples = samples.filter(sample => stamp - sample.stamp < 250)
        const next = scorePractice(recording.data, reference.current?.currentTime ?? 0, poses, samples[0]?.wrists ?? {})
        samples.push({ stamp, wrists })
        if (next) {
          lastValid = now
          setScores(next)
          for (const metric of Object.keys(totals)) totals[metric] += next[metric]
          count++
          motion += next.moved
        }
      }
      if (now - lastValid > 500) {
        setScores(null)
      }
      if (now - started < duration) return
      window.clearInterval(timer)
      const passed = count >= MIN_SCORE_SAMPLES && totals.total / count >= MATCH_THRESHOLD && motion >= MIN_MOTION
      const xp = context
        ? context.recordAttempt(passed)
        : useProgress.getState().recordAttempt(signId, passed, !missed.current)
      const average = count ? Object.fromEntries(Object.entries(totals).map(([key, value]) => [key, value / count])) : null
      const tip = passed ? null : checkerTip(average, count, motion)
      if (!passed) {
        missed.current = true
        setRetryTip(tip)
      }
      recordMiraAttempt(signId, passed, tip)
      setScores(average)
      setEarnedXP(xp)
      successAction.current = context ? onBack : () => chooseSign(SIGN_IDS[(SIGN_IDS.indexOf(signId) + 1) % SIGN_IDS.length])
      setAttempt(passed ? 'success' : 'retry')
    }, SCORE_TICK_MS)
    return () => window.clearInterval(timer)
  }, [attempt, context, onBack, recording, signId, speed, tracking.handsRef, tracking.status])

  useEffect(() => {
    if (attempt !== 'success') return
    const timer = window.setTimeout(() => successAction.current?.(), SUCCESS_MS)
    return () => window.clearTimeout(timer)
  }, [attempt])

  useEffect(() => {
    function onKeyDown(event) {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.target.closest?.('input,textarea,select,[contenteditable]')) return
      if (event.shiftKey && event.key.toLowerCase() === 'd') setDebug(value => !value)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  function chooseSign(id) {
    useMira.getState().dismiss()
    missed.current = false
    setSign(id)
    setScores(null)
    setAttempt('idle')
  }

  function toggleCamera() {
    if (active) {
      tracking.stopCamera()
      setScores(null)
      if (attempt !== 'success') setAttempt('idle')
    } else {
      tracking.startCamera()
    }
  }

  function startAttempt() {
    useMira.getState().dismiss()
    setScores(null)
    setCountdown(3)
    setAttempt('ready')
    tracking.startCamera()
  }

  const feedback = {
    idle: 'Watch the teacher, then try the sign with your camera.',
    ready: tracking.status === 'live' ? 'Bring your signing hand into view.' : 'Waiting for the camera and hand tracker.',
    tracking: scores ? (scores.handshape < .65 ? 'Match the finger shape in the reference.' : 'Follow the movement in the reference.') : 'Hold your signing hand where the camera can see it.',
    success: context ? 'Moving to the next exercise.' : 'Loading the next sign.',
    retry: retryTip,
  }

  return <main className="studio premium-practice">
    <header className="practice-heading">
      <div>
        <PillButton onClick={onBack} className="practice-back"><ArrowLeft size={16} />{context ? 'Back to lesson' : 'Back to Learn'}</PillButton>
        <SectionTitle title="Practice studio" />
      </div>
      <PillButton aria-keyshortcuts="Shift+D" aria-pressed={debug} onClick={() => setDebug(value => !value)}>Tracking debug</PillButton>
    </header>

    <div className="practice-workspace">
      <GlassCard as="section" className="reference-card" aria-label="Teacher reference">
        <p className="mono-label">Teacher reference</p>
        <h2>{sign.name}</h2>
        <div className="reference-film">
          <video key={signId} ref={reference} src={sign.videoUrl} poster={sign.posterUrl}
            aria-label={`${sign.name} reference video`} autoPlay playsInline loop muted
            onLoadedMetadata={event => { event.currentTarget.playbackRate = speed }} data-mirrored={mirrored} />
        </div>
        <figure className="teacher-example">
          {recording?.data ? <Suspense fallback={<div className="teacher-replay"><p>Loading 3D replay…</p></div>}>
            <TeacherReplay videoRef={reference} data={recording.data} mirrored={mirrored} />
          </Suspense> : <div className="teacher-replay"><p>{recording?.error ? '3D replay unavailable' : 'Loading 3D replay…'}</p></div>}
          <figcaption className="mono-label">Synced 3D replay</figcaption>
        </figure>
        <div className="reference-controls">
          <PillButton disabled={busy} onClick={() => {
            const rate = speed === 1 ? .5 : 1
            setSpeed(rate)
            if (reference.current) reference.current.playbackRate = rate
          }} aria-label="Toggle playback speed"><Play size={14} /> {speed}×</PillButton>
          <PillButton aria-pressed={mirrored} onClick={() => setMirrored(value => !value)}><FlipHorizontal2 size={15} /> Mirror</PillButton>
        </div>
        {!context && <label className="reference-select"><span>Choose a sign</span>
          <select value={signId} disabled={busy} onChange={event => chooseSign(event.target.value)}>
            {SIGN_IDS.map(id => <option key={id} value={id}>{signs[id].name}</option>)}
          </select>
        </label>}
      </GlassCard>

      <section className="stage practice-stage light-stage" aria-label="Your live light hand" data-state={attempt}>
        <div className="light-stage-label mono-label"><ScanLine size={16} /> Your hands</div>
        <LightHandStage handsRef={tracking.handsRef} active={active} score={scores?.total}
          celebrated={attempt === 'success'} recordRender={tracking.recordRender} />
        {debug && <TrackingDebug {...tracking} />}
        {attempt === 'success' && <Celebration word={sign.name} xp={earnedXP} />}
      </section>

      <GlassCard as="section" className="match-card" aria-label="Live match score">
        <p className="mono-label"><Sparkles size={15} /> {attempt === 'success' || attempt === 'retry' ? 'Attempt average' : 'Live match'}</p>
        <div className="score-number">{scores ? <>{Math.round(scores.total * 100)}<small>%</small></> : '—'}</div>
        <div className="score-bars">{['handshape', 'location', 'movement'].map(metric => {
          const value = scores ? Math.round(scores[metric] * 100) : null
          return <div key={metric}>
            <div><span>{metric[0].toUpperCase() + metric.slice(1)}</span><span className="sub-score">{value === null ? '—' : `${value}%`}</span></div>
            <div className="match-meter" role="meter" aria-label={metric} aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={value ?? 0} aria-valuetext={value === null ? 'Awaiting a pose' : undefined}>
              <i style={{ '--fill': (value ?? 0) / 100 }} />
            </div>
          </div>
        })}</div>
        <div className="attempt-feedback" role="status" data-state={attempt}>
          <strong>{attempt === 'success' && <CircleCheck size={16} />} {STATE_LABELS[attempt]}
            {attempt === 'ready' && tracking.status === 'live' ? ` · ${countdown}` : ''}</strong>
          <p>{feedback[attempt]}</p>
        </div>
        <PillButton variant="primary" disabled={!recording?.data || (busy && tracking.status !== 'error')} onClick={startAttempt}>
          {attempt === 'retry' ? <RotateCcw size={17} /> : <Camera size={17} />}
          {attempt === 'retry' ? 'Try again' : 'Start attempt'}
        </PillButton>
      </GlassCard>
    </div>

    <GlassCard className="practice-bottom">
      <CameraPanel debug={debug} handsRef={tracking.handsRef} stream={tracking.stream}
        status={tracking.status} message={tracking.message} onToggle={toggleCamera} />
      <div className="practice-progress">
        <p className="mono-label">{context ? 'Level progress' : 'Attempt progress'}</p>
        <strong>{context ? context.title : sign.name}</strong>
        <progress max={context?.count ?? 1} value={context ? context.index + Number(attempt === 'success') : Number(attempt === 'success' || attempt === 'retry')}
          aria-label={context ? 'Level progress' : 'Attempt progress'} />
        <small>{context ? `${context.index + Number(attempt === 'success')} of ${context.count} exercises complete` : STATE_LABELS[attempt]}</small>
      </div>
    </GlassCard>
    <footer className="credit">
      Teacher model by Elena FF (Sketchfab), <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.
      {' '}<a href="https://sketchfab.com/3d-models/rigged-hand-eae97cc2a742413cb5338ab942b12c1e">Model source</a>.
      {' '}Sign videos by AI4Bharat, IIT Madras (INCLUDE), CC BY 4.0.
    </footer>
  </main>
}
