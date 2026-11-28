import { ArrowLeft, Camera, CircleCheck, FlipHorizontal2, Play, RotateCcw, ScanLine, Sparkles } from 'lucide-react'
import { GlassCard, PillButton, SectionTitle } from './components/ui.jsx'
import { signs } from './data/curriculum.js'
import { useSignData } from './learn/SignPreview.jsx'
import { scorePractice } from './practiceScore.js'
import { useEffect, useRef, useState } from 'react'
import { CameraPanel, TrackingDebug } from './CameraPanel.jsx'
import { useHandTracking } from './useHandTracking.js'
import { createCalibrationCollector, readCalibration, saveCalibration } from './practiceCalibration.js'
import HandScene from './HandScene.jsx'
import { WristDiagnostics } from './WristDiagnostics.jsx'
import { GESTURE_LABELS } from './gestureFixtures.js'


const MODEL_SOURCE = 'https://sketchfab.com/3d-models/free-pack-vr-hands-rigged-b3b8309e59c748e3956531c8f57dd233'
const MODEL_LICENSE = 'https://creativecommons.org/licenses/by/4.0/'

export default function PracticeStudio({ onBack, context }) {
  const [modelChoice, setModelChoice] = useState('polyone')
  const [showSkeleton, setShowSkeleton] = useState(false)
  const [fingerOverlay, setFingerOverlay] = useState(false)
  const [diagnostics, setDiagnostics] = useState(null)
  const [cameraRequest, setCameraRequest] = useState(null)
  const videoRef = useRef(null)
  const reference = useRef(null)
  const [signId, setSign] = useState(context?.signId ?? 'hello')
  const sign = signs[signId]
  const recording = useSignData(sign.dataUrl)
  const [speed, setSpeed] = useState(1)
  const [mirrored, setMirrored] = useState(false)
  const [attempt, setAttempt] = useState('idle')
  const [countdown, setCountdown] = useState(3)
  const [scores, setScores] = useState(null)
  const attemptStarted = useRef(0)
  const attemptStats = useRef({ sum: 0, count: 0, motion: 0 })
  const samples = useRef([])
  const lastScoreAt = useRef(0)
  const [debug, setDebug] = useState(false)
  const [glow, setGlow] = useState(false)
  const [calibration, setCalibration] = useState(readCalibration)
  const [calibrating, setCalibrating] = useState(false)
  const [calibrationProgress, setCalibrationProgress] = useState(0)
  const collect = useRef(null)
  const fixtureOverlay = import.meta.env.DEV && Boolean(diagnostics &&
    Object.values(diagnostics).some((pose) => pose in GESTURE_LABELS))
  const showFingers = import.meta.env.DEV && (fingerOverlay || fixtureOverlay)
  const tracking = useHandTracking(videoRef, cameraRequest, (hands, now) => collect.current?.(hands, now))

  useEffect(() => {
    if (tracking.status !== 'live' || attempt !== 'ready' || calibrating) return
    const start = performance.now()
    setCountdown(3)
    const timer = window.setInterval(() => {
      const remaining = Math.ceil(3 - (performance.now() - start) / 1000)
      setCountdown(Math.max(0, remaining))
      if (remaining <= 0) {
        window.clearInterval(timer)
        if (reference.current) {
          reference.current.currentTime = 0
          reference.current.play().catch(() => {})
        }
        attemptStarted.current = performance.now()
        attemptStats.current = { sum: 0, count: 0, motion: 0 }
        samples.current = []
        lastScoreAt.current = 0
        setAttempt('tracking')
      }
    }, 80)
    return () => window.clearInterval(timer)
  }, [attempt, tracking.status, calibrating])

  useEffect(() => {
    if (attempt !== 'tracking' || !recording?.data || tracking.status !== 'live') return
    const timer = window.setInterval(() => {
      const now = performance.now()
      const tracks = tracking.handsRef.current
      const stamp = Math.max(0, ...Object.values(tracks).filter(hand => hand.detected).map(hand => hand.lastSeenMs))
      const snapshot = Object.fromEntries(Object.entries(tracks).filter(([,hand]) => hand.detected)
        .map(([side, hand]) => [side, hand.imageLandmarks[0]]))
      samples.current.push({ now, snapshot })
      samples.current = samples.current.filter(sample => now - sample.now <= 240)
      const next = stamp && stamp !== lastScoreAt.current && now - stamp < 300
        ? scorePractice(recording.data, reference.current?.currentTime ?? 0, tracks, samples.current[0]?.snapshot ?? {}) : null
      if (next) {
        lastScoreAt.current = stamp
        setScores(next)
        attemptStats.current.sum += next.total
        attemptStats.current.count++
        attemptStats.current.motion += next.moved
      } else if (lastScoreAt.current && now - lastScoreAt.current > 500) {
        setScores(null)
      }
      const duration = Math.max(4.8, recording.data.duration / speed * 2) * 1000
      if (now - attemptStarted.current > duration) {
        const { sum, count, motion } = attemptStats.current
        setAttempt(count >= 8 && sum / count >= .73 && motion >= .08 ? 'success' : 'retry')
      }
    }, 110)
    return () => window.clearInterval(timer)
  }, [attempt, recording, speed, tracking.handsRef, tracking.status])

  function beginCalibration() {
    setCalibrationProgress(0)
    setCalibrating(true)
    collect.current = createCalibrationCollector(setCalibrationProgress, (side, ratios) => {
      const next = { ...calibration, [side]: ratios }
      saveCalibration(next)
      setCalibration(next)
      setCalibrating(false)
      collect.current = null
    })
  }

  function skipCalibration() {
    collect.current = null
    setCalibrating(false)
  }

  function toggleCamera() {
    const start = !cameraRequest || tracking.status === 'error'
    if (start && !Object.keys(calibration).length) beginCalibration()
    if (!start) { skipCalibration(); setAttempt('idle') }
    setCameraRequest(start ? Symbol('camera request') : null)
  }

  function startAttempt() {
    setScores(null)
    setCountdown(3)
    setAttempt('ready')
    if (!cameraRequest || tracking.status === 'error') toggleCamera()
  }

  function toggleDiagnostics() {
    setCameraRequest(null)
    setAttempt('idle')
    skipCalibration()
    setDiagnostics(poses => poses ? null : { Left: 'front', Right: 'front' })
  }

  useEffect(() => {
    function onKeyDown(event) {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.target.closest?.('input,textarea,select,[contenteditable]')) return
      if (event.key.toLowerCase() === 'd' && event.shiftKey) setDebug(value => !value)
      if (event.key.toLowerCase() === 's') setShowSkeleton(value => !value)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const stateLabels = { idle: 'Ready to practice', ready: 'Get ready', tracking: 'Tracking', success: 'Great job', retry: 'Try again' }
  const messages = {
    idle: 'Watch the sign, then try it with your camera.',
    ready: calibrating ? 'Calibrate your hand or skip to begin.' : 'Bring your hands into the frame.',
    tracking: scores ? (scores.handshape < .65 ? 'Match the finger shape in the reference.' : 'Keep following the movement in the reference.') : 'Hold your signing hand where the camera can see it.',
    success: 'Your shape and movement matched the reference.',
    retry: 'Watch the reference again and follow it at your pace.',
  }
  return (
    <main className="studio premium-practice">
      <header className="practice-heading">
        <div><PillButton onClick={onBack} className="practice-back"><ArrowLeft size={16}/> {context ? 'Back to lesson' : 'Back to Learn'}</PillButton>
          <SectionTitle title="Practice studio" /></div>
        <div className="studio-controls">

          <button type="button" className="skeleton-toggle" aria-pressed={glow} onClick={() => setGlow(value => !value)}>Glow</button>
          <button type="button" className="skeleton-toggle" aria-keyshortcuts="Shift+D" aria-pressed={debug} onClick={() => setDebug(value => !value)}>Tracking debug</button>
          <select className="model-select" aria-label="Hand model" value={modelChoice}
            onChange={(event) => setModelChoice(event.target.value)}>
            <option value="polyone">PolyOne hands</option>
            <option value="realistic">Realistic hands</option>
          </select>
          {import.meta.env.DEV && (
            <>
              <button className="skeleton-toggle" aria-pressed={Boolean(diagnostics)} onClick={toggleDiagnostics}>
                Wrist test
              </button>
              <button className="skeleton-toggle" aria-pressed={showFingers} disabled={fixtureOverlay}
                onClick={() => setFingerOverlay((shown) => !shown)}>
                Finger overlay
              </button>
            </>
          )}
          <button className="skeleton-toggle" aria-pressed={showSkeleton} aria-keyshortcuts="S"
            onClick={() => setShowSkeleton((visible) => !visible)}>
            <span>Skeleton</span><kbd>S</kbd>
          </button>
        </div>
      </header>
      <div className="practice-workspace">
      <GlassCard as="section" className="reference-card" aria-label="Reference sign">
        <p className="mono-label">Reference sign</p>
        <h2>{sign.name}</h2>
        <div className="reference-film"><video key={signId} ref={reference} src={sign.videoUrl} poster={sign.posterUrl}
          aria-label={`${sign.name} reference video`} autoPlay playsInline loop muted
          onLoadedMetadata={event => { event.currentTarget.playbackRate = speed }} data-mirrored={mirrored} /></div>
        <div className="reference-controls">
          <PillButton onClick={() => { const value = speed === 1 ? .5 : 1; setSpeed(value); if (reference.current) reference.current.playbackRate = value }}
            aria-label="Toggle playback speed"><Play size={14}/> {speed}×</PillButton>
          <PillButton aria-pressed={mirrored} onClick={() => setMirrored(value => !value)}><FlipHorizontal2 size={15}/> Mirror</PillButton>
        </div>
        {!context && <label className="reference-select"><span>Choose a sign</span><select value={signId} onChange={event => {
          setSign(event.target.value); setScores(null); setAttempt('idle')
        }}>{Object.entries(signs).map(([id,item]) => <option key={id} value={id}>{item.name}</option>)}</select></label>}
      </GlassCard>
      <section className="stage practice-stage" aria-label="Interactive 3D hand model">
        <p className="mono-label stage-label"><ScanLine size={15}/> Hand mirror</p>
        <HandScene calibration={calibration} glow={glow} recordRender={tracking.recordRender} modelChoice={modelChoice} showSkeleton={showSkeleton} handsRef={tracking.handsRef} cameraActive={['starting', 'loading', 'live'].includes(tracking.status)} diagnostics={diagnostics} showFingers={showFingers} />
        <div className="stage-decoration" aria-hidden="true">
          <i /><i /><i /><i />
        </div>
        {debug && <TrackingDebug {...tracking} />}
        {calibrating && !['error', 'off'].includes(tracking.status) && <div className="calibration-panel">
          <strong>Hold your hand open, palm facing the camera</strong>
          <progress max="1" value={calibrationProgress} aria-label="Two-second calibration" />
          <button type="button" className="camera-toggle" onClick={skipCalibration}>Skip calibration</button>
        </div>}
        {showFingers && (
          <aside className="finger-legend" aria-label="Finger overlay legend">
            <span>Rig bones</span><span>Landmark directions</span>
          </aside>
        )}
        {import.meta.env.DEV && diagnostics && <WristDiagnostics poses={diagnostics}
          onChange={(side, pose) => setDiagnostics((current) => ({ ...current, [side]: pose }))} />}
        <p className="orbit-hint">Drag to orbit · Scroll to zoom</p>
      </section>
      <GlassCard as="section" className="match-card" aria-label="Live match score">
        <p className="mono-label"><Sparkles size={15}/> Live match</p>
        <div className="score-number">{scores ? <>{Math.round(scores.total*100)}<small>%</small></> : '—'}</div>
        <div className="score-bars">{['handshape','location','movement'].map(metric => <div key={metric}>
          <div><span>{metric[0].toUpperCase()+metric.slice(1)}</span><span>{scores ? `${Math.round(scores[metric]*100)}%` : '—'}</span></div>
          <div className="match-meter" role="meter" aria-label={metric} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((scores?.[metric] ?? 0)*100)}>
            <i style={{ '--fill': scores?.[metric] ?? 0 }} /></div>
        </div>)}</div>
        <div className="attempt-feedback" role="status" data-state={attempt}>
          <strong>{attempt === 'success' && <CircleCheck size={16}/>} {stateLabels[attempt]}{attempt === 'ready' && !calibrating && tracking.status === 'live' ? ` · ${countdown}` : ''}</strong>
          <p>{messages[attempt]}</p>
        </div>
        <PillButton variant="primary" disabled={!recording?.data || (tracking.status !== 'error' && (attempt === 'ready' || attempt === 'tracking')) || Boolean(diagnostics)}
          onClick={startAttempt}>{attempt === 'retry' || attempt === 'success' ? <RotateCcw size={17}/> : <Camera size={17}/>}
          {attempt === 'retry' || attempt === 'success' ? 'Practice again' : 'Start attempt'}</PillButton>
      </GlassCard>
      </div>
      <GlassCard className="practice-bottom">
        {!diagnostics && <CameraPanel debug={debug} handsRef={tracking.handsRef} onCalibrate={beginCalibration}
          videoRef={videoRef} status={tracking.status} message={tracking.message} onToggle={toggleCamera} />}
        <div className="practice-progress">
          <p className="mono-label">{context ? 'Level progress' : 'Attempt progress'}</p>
          <strong>{context ? context.title : sign.name}</strong>
          <progress max={context?.count ?? 1} value={context?.index ?? Number(attempt === 'success' || attempt === 'retry')} aria-label={context ? 'Level progress' : 'Attempt progress'} />
          <small>{context ? `${context.index} of ${context.count} exercises complete` : stateLabels[attempt]}</small>
        </div>
      </GlassCard>
      <footer className="credit">
        {modelChoice === 'realistic' ? (
          <>Hand models: <a href="https://sketchfab.com/3d-models/rigged-hand-eae97cc2a742413cb5338ab942b12c1e">Rigged hand</a> by Elena FF,{' '}
            <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. Supplied left asset mirrored.</>
        ) : (
          <>Hand models: <a href={MODEL_SOURCE}>"Free Pack - VR Hands (Rigged)"</a> by PolyOne Studio (Sketchfab),{' '}
            <a href={MODEL_LICENSE}>CC BY</a>.</>
        )}
      </footer>
    </main>
  )
}
