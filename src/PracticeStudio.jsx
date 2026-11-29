import { useRef, useState } from 'react'
import { ArrowLeft, FlipHorizontal2, Play } from 'lucide-react'
import { TrackingDebug } from './CameraPanel.jsx'
import { useCameraSession } from './CameraSession.jsx'
import { GlassCard, PillButton, SectionTitle } from './components/ui.jsx'
import { signs } from './data/curriculum.js'
import { SignCredits, SyncedReplay } from './learn/SignPreview.jsx'
import DemoAttempt from './checker/DemoAttempt.jsx'
import { RULE_SIGNS } from './checker/signParameters.js'
import SigningAttempt from './checker/SigningAttempt.jsx'
import { useProgress } from './state/progress.js'
import { useMira } from './state/mira.js'
import './styles/light-practice.css'

const SIGN_IDS = Object.keys(signs)

export default function PracticeStudio({ onBack, copyExercise }) {
  const [signId, setSign] = useState(copyExercise?.signId ?? SIGN_IDS[0])
  const [speed, setSpeed] = useState(1)
  const [mirrored, setMirrored] = useState(false)
  const [revision, setRevision] = useState(0)
  const [review, setReview] = useState(false)
  const [state, setState] = useState('ready')
  const [debug, setDebug] = useState(false)
  const reference = useRef(null)
  const sign = signs[signId]
  const useDemoChecker = RULE_SIGNS.includes(signId)
  const tracking = useCameraSession()
  const active = ['starting', 'loading', 'live'].includes(tracking.status)
  const busy = ['tracking', 'checking', 'success'].includes(state)

  function playbackRate(value) {
    setSpeed(value)
    if (reference.current) reference.current.playbackRate = value
  }

  function chooseSign(id) {
    useMira.getState().dismiss()
    setSign(id)
    setReview(false)
    setState('ready')
  }

  function stop() {
    tracking.stopCamera()
    setRevision(value => value + 1)
    setState('ready')
  }

  return <main className="studio premium-practice">
    <header className="practice-heading">
      <div>
        <PillButton onClick={onBack} className="practice-back"><ArrowLeft size={16} />{copyExercise ? 'Back to lesson' : 'Back to Learn'}</PillButton>
        <SectionTitle title="Practice studio" />
      </div>
      <div className="practice-camera-controls">
        {!useDemoChecker && active && <PillButton onClick={stop}>Stop camera</PillButton>}
        {!useDemoChecker && import.meta.env.DEV && <PillButton aria-pressed={debug} onClick={() => setDebug(value => !value)}>Tracking debug</PillButton>}
      </div>
    </header>

    <div className="practice-signing-workspace">
      <GlassCard as="section" className="reference-card" aria-label="Teacher reference">
        <p className="mono-label">Teacher reference</p>
        <h2>{sign.name}</h2>
        <div className="reference-film">
          <video ref={reference} src={sign.videoUrl} poster={sign.posterUrl}
            aria-label={`${sign.name} reference video`} autoPlay playsInline loop muted
            onLoadedMetadata={event => { event.currentTarget.playbackRate = speed }} data-mirrored={mirrored} />
        </div>
        <figure className="teacher-example">
          <div className="teacher-replay" data-mirrored={mirrored}><SyncedReplay id={signId} videoRef={reference} /></div>
          <figcaption className="mono-label">Synced 3D replay</figcaption>
        </figure>
        <div className="reference-controls">
          <PillButton onClick={() => playbackRate(speed === 1 ? .5 : 1)} aria-label="Toggle playback speed"><Play size={14} /> {speed}×</PillButton>
          <PillButton aria-pressed={mirrored} onClick={() => setMirrored(value => !value)}><FlipHorizontal2 size={15} /> Mirror</PillButton>
        </div>
        {!copyExercise && <label className="reference-select"><span>Choose a sign</span>
          <select value={signId} disabled={busy} onChange={event => chooseSign(event.target.value)}>
            {SIGN_IDS.map(id => <option key={id} value={id}>{signs[id].name}</option>)}
          </select>
        </label>}
      </GlassCard>

      <section aria-label="Your live 3D hands">
        {useDemoChecker ? <DemoAttempt key={signId} signId={signId}
          onPass={() => copyExercise ? copyExercise.recordAttempt(true) : useProgress.getState().recordAttempt(signId, true, true)}
          onAdvance={copyExercise ? onBack : undefined} /> : review ? <PillButton variant="primary" onClick={() => { setReview(false); playbackRate(1) }}>Back to signing</PillButton>
          : <SigningAttempt key={`${signId}-${revision}`} signId={signId} auto={false} onState={setState}
            onVerdict={({ passed }, misses) => copyExercise
              ? copyExercise.recordAttempt(passed)
              : useProgress.getState().recordAttempt(signId, passed, misses === 0)}
            onAdvance={copyExercise ? onBack : () => chooseSign(SIGN_IDS[(SIGN_IDS.indexOf(signId) + 1) % SIGN_IDS.length])}
            onWatch={() => {
              if (reference.current) reference.current.currentTime = 0
              playbackRate(.5)
              setReview(true)
            }} />}
        {!useDemoChecker && debug && <TrackingDebug {...tracking} />}
      </section>
    </div>
    <SignCredits />
  </main>
}
