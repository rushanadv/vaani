import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useCameraSession } from '../CameraSession.jsx'
import { PillButton } from '../components/ui.jsx'
import { FINGER_LANDMARKS } from '../fingerLandmarks.js'
import { samplePose } from '../practiceTracking.js'
import { signs } from '../data/curriculum.js'
import { frameFeatures, SAMPLE_MS } from './features.js'
import { BUFFER_MS, CHECK_MS, compactTemplate, DEMO_SIGNS, loadDemoReferences, THRESHOLD, TRACK_HOLD_MS, trimReference } from './levelOne.js'
import './demo.css'

const PracticeHands = lazy(() => import('../PracticeHands.jsx'))
const EDGES = [...Object.values(FINGER_LANDMARKS).flatMap(chain => chain.slice(1).map((to,i) => [chain[i],to])),
  [0,1], [0,5], [5,9], [9,13], [13,17], [17,0]]
const COUNTDOWN = 3000
const RECORD_MS = 3000
const TIP_MS = 6000

class OptionalHandBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed ? <p>3D preview unavailable. The camera checker is still active.</p> : this.props.children
  }
}

function Webcam({ stream, handsRef }) {
  const video = useRef(null)
  const canvas = useRef(null)
  useEffect(() => {
    if (!stream) return
    const player = video.current
    player.srcObject = stream
    player.play().catch(() => {})
    return () => { player.srcObject = null }
  }, [stream])
  useEffect(() => {
    const surface = canvas.current
    const player = video.current
    const ctx = surface.getContext('2d')
    let id
    function render(now) {
      id = requestAnimationFrame(render)
      const { videoWidth: w, videoHeight: h } = player
      const { width, height } = surface
      ctx.clearRect(0, 0, width, height)
      if (!player.srcObject || !w || !h) return
      const fit = Math.min(width/w,height/h)
      const x = (width - w*fit)/2, y = (height - h*fit)/2
      for (const hand of Object.values(handsRef.current)) {
        const age = now-hand.receivedMs
        if (age > TRACK_HOLD_MS) continue
        const points = samplePose(hand, now).imageLandmarks
        ctx.globalAlpha = Math.min(1,(TRACK_HOLD_MS-age)/80)
        ctx.strokeStyle = '#73f6d8'
        ctx.fillStyle = '#f0fffb'
        ctx.lineWidth = 2.5
        ctx.lineCap = 'round'
        ctx.beginPath()
        for (const [a,b] of EDGES) {
          ctx.moveTo(x+points[a].x*w*fit,y+points[a].y*h*fit)
          ctx.lineTo(x+points[b].x*w*fit,y+points[b].y*h*fit)
        }
        ctx.stroke()
        for (const p of points) {
          ctx.beginPath()
          ctx.arc(x+p.x*w*fit,y+p.y*h*fit,2.6,0,Math.PI*2)
          ctx.fill()
        }
      }
    }
    const observer = new ResizeObserver(([entry]) => {
      surface.width = Math.max(1,Math.round(entry.contentRect.width))
      surface.height = Math.max(1,Math.round(entry.contentRect.height))
    })
    observer.observe(surface)
    id = requestAnimationFrame(render)
    return () => { cancelAnimationFrame(id); observer.disconnect() }
  }, [handsRef])
  return <div className="demo-webcam" data-hand-nav-ignore>
    <video ref={video} muted playsInline aria-label="Mirrored webcam" />
    <canvas ref={canvas} aria-hidden="true" />
    {!stream && <span>Camera preview</span>}
  </div>
}

function asFeatures(tracking, now) {
  const pose = tracking.bodyRef.current
  if (!pose?.filteredBody || now - pose.receivedMs > TRACK_HOLD_MS) return null
  const point = ({x,y,z}) => [x,y,z]
  const hands = Object.fromEntries(Object.entries(tracking.handsRef.current).flatMap(([side, hand]) => {
    if (now-hand.receivedMs > TRACK_HOLD_MS) return []
    return [[side.toLowerCase(), {world: hand.worldLandmarks.map(point),image: hand.imageLandmarks.map(point)}]]
  }))
  return Object.keys(hands).length ? frameFeatures({ hands, ...pose, body:pose.filteredBody }, pose.aspect) : null
}

function DebugPanel({ status, result, history, diagnostic, error, source }) {
  return <aside className="demo-debug" aria-label="Checker debug">
    <dl>
      <div><dt>Camera running</dt><dd>{diagnostic.camera ? 'Yes' : 'No'} ({status})</dd></div>
      <div><dt>MediaPipe FPS</dt><dd>{diagnostic.fps?.toFixed(1) ?? '—'}</dd></div>
      <div><dt>Hands detected</dt><dd>{diagnostic.hands || 'None'}{diagnostic.raw && <small>Raw {diagnostic.raw}</small>}</dd></div>
      <div><dt>Pose detected</dt><dd>{diagnostic.pose ? 'Yes' : 'No'}</dd></div>
      <div><dt>Checker calls</dt><dd>{diagnostic.calls ?? 0}</dd></div>
      <div><dt>References</dt><dd>{source || 'Loading'}</dd></div>
      <div><dt>Score</dt><dd>{result ? Math.round(result.score)+'%' : '—'}</dd></div>
      <div><dt>Handshape / Location</dt><dd>{result ? `${Math.round(result.handshape)}% / ${Math.round(result.location)}%` : '—'}</dd></div>
      <div><dt>Last error</dt><dd>{error || diagnostic.error || 'None'}</dd></div>
    </dl>
    <svg viewBox="0 0 150 36" role="img" aria-label="Score history" preserveAspectRatio="none">
      <path d="M 0 11 H 150" stroke="#70958c" strokeDasharray="3 3" />
      <polyline points={history.map((n,i)=>`${i*150/23},${36-n*.36}`).join(' ')} fill="none" stroke="#147366" strokeWidth="2" />
    </svg>
  </aside>
}

function downloadReference(file, path) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(file)+'\n'], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = path.split('/').slice(-2).join('-')
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function DemoAttempt({ signId, allowReference = false, onPass, onAdvance, test = false, testFull, onTest }) {
  const tracking = useCameraSession()
  const latest = useRef(tracking)
  latest.current = tracking
  const callbacks = useRef({ onPass, onAdvance, onTest })
  callbacks.current = { onPass, onAdvance, onTest }
  const { status, demoTrackingRef, releasePageCamera } = tracking
  const [references,setReferences] = useState(null)
  const [error,setError] = useState('')
  const [result,setResult] = useState(null)
  const [history,setHistory] = useState([])
  const [diagnostic,setDiagnostic] = useState({})
  const [debug,setDebug] = useState(true)
  const [optional3D,setOptional3D] = useState(false)
  const [dominant,setDominant] = useState(() => localStorage.getItem('vaani:dominant-hand') === 'left' ? 'left' : 'right')
  const [captureStatus,setCaptureStatus] = useState('')
  const [capturing,setCapturing] = useState(false)
  const [passed,setPassed] = useState(false)
  const [tip,setTip] = useState('')
  const capture = useRef(null)
  const isPassed = useRef(false)
  const resumeAt = useRef(0)

  useEffect(() => {
    demoTrackingRef.current = true
    return () => {
      demoTrackingRef.current = false
      releasePageCamera()
    }
  }, [demoTrackingRef, releasePageCamera])

  useEffect(() => {
    const abort = new AbortController()
    loadDemoReferences(abort.signal).then(value => {
      if (abort.signal.aborted) return
      setReferences(value)
      setError(value.errors.join(' · '))
    }).catch(error => { if (!abort.signal.aborted) setError(error.message) })
    return () => abort.abort()
  }, [])

  useEffect(() => {
    function toggle(event) {
      if (event.key.toLowerCase() === 'd' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey &&
          !event.target.closest?.('input,textarea,select,[contenteditable]')) setDebug(value => !value)
    }
    window.addEventListener('keydown',toggle)
    return () => window.removeEventListener('keydown',toggle)
  }, [])

  useEffect(() => {
    let worker, queued = null, watchdog, advanceTimer, disposed = false
    let stamp = 0, lastValid = 0, calls = 0, nextCheck = 0, nextHud = 0, motionSince = 0, lastMotion = 0, streak = 0
    let buffer = []
    const abort = new AbortController()

    async function finishedCapture(take) {
      try {
        if (take.mode === 'test') {
          if (take.frames.length < 5) throw new Error('Too few tracked frames. Keep your shoulders and hand in view.')
          const { scores } = await new Promise((resolve,reject) => submit(take.frames, resolve, reject))
          if (!disposed) { take.onTest?.(scores); setCaptureStatus('Attempt scored.') }
        } else {
          const frames = trimReference(take.frames, dominant)
          if (!frames) throw new Error('Too little signing motion recorded. Keep shoulders and the signing hand in view.')
          const file = { signId, frames: compactTemplate(frames) }
          let filename = `${signId}-reference.json`
          try {
            const response = await fetch('/__checker/reference', {
              method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(file), signal:abort.signal,
            })
            const data = await response.json()
            if (!response.ok) throw new Error(data.error ?? 'Could not save reference')
            filename = data.path
            if (disposed) return
            const next = await loadDemoReferences(abort.signal)
            if (disposed) return
            setReferences(next)
            setCaptureStatus(`Saved ${data.path} and downloaded JSON.`)
          } catch (error) {
            if (disposed) return
            setError(error.message)
            setCaptureStatus('Downloaded JSON. The reference could not be loaded from disk.')
          }
          downloadReference(file, filename)
        }
      } catch (error) {
        if (!disposed) {
          setError(error.message)
          setCaptureStatus(error.message)
        }
      } finally {
        if (!disposed) {
          // A reference recording must never count as a verification attempt.
          resumeAt.current = performance.now() + 800
          setCapturing(false)
        }
      }
    }

    function reportFailure(error) {
      const pending = queued
      queued = null
      clearTimeout(watchdog)
      worker?.terminate()
      worker = null
      streak = 0
      pending?.reject(error)
      setError(error.message)
    }

    function submit(frames, resolve, reject = () => {}) {
      if (queued) { reject(new Error('The checker is already working.')); return }
      try {
        if (!references) throw new Error('References are still loading.')
        worker ??= new Worker(new URL('./levelOne.worker.js', import.meta.url), {type:'module'})
        worker.onmessage = ({data}) => {
          if (data.error) { reportFailure(new Error(data.error)); return }
          const pending = queued
          queued = null
          clearTimeout(watchdog)
          pending?.resolve(data)
        }
        worker.onerror = event => reportFailure(new Error(event.message || 'Checker worker failed.'))
        queued = { resolve, reject }
        worker.postMessage({ frames, dominant, signId, library: references.library })
        calls++
        watchdog = setTimeout(() => reportFailure(new Error('Checker worker timed out.')),2500)
      } catch (error) {
        if (queued) reportFailure(error)
        else { reject(error); setError(error.message) }
      }
    }

    function tick() {
      const current = latest.current
      const now = performance.now()
      const body = current.bodyRef.current
      if (now >= nextHud) {
        nextHud = now + 250
        setDiagnostic({
          camera: Boolean(current.stream?.getVideoTracks().some(track=>track.readyState==='live')),
          fps: current.metricsRef.current.inference.fps,
          raw: current.metricsRef.current.raw?.join(', '),
          hands: Object.values(current.handsRef.current).filter(hand=>now-hand.receivedMs<=TRACK_HOLD_MS)
            .map(hand=>`${hand.side} ${Math.round(hand.score*100)}%${hand.detected?'':' (held)'}`).join(', '),
          pose: Boolean(body && !body.error && now-body.receivedMs <= TRACK_HOLD_MS),
          calls,
          error: current.message || body?.error || current.metricsRef.current.lastError,
        })
      }

      const hands = Object.values(current.handsRef.current).filter(hand => hand.detected)
      const newest = Math.max(0,...hands.map(hand=>hand.receivedMs))
      let row
      if (newest > stamp) {
        stamp = newest
        row = asFeatures(current, now)
        if (row) lastValid = now
      }
      const take = capture.current
      if (take) {
        if (now < take.start) {
          const label = String(Math.ceil((take.start-now)/1000))
          if (take.label !== label) setCaptureStatus(take.label = label)
        } else if (now < take.start + RECORD_MS) {
          if (take.label !== 'Recording…') setCaptureStatus(take.label = 'Recording…')
          if (row) take.frames.push(row)
        } else {
          capture.current = null
          resumeAt.current = Infinity
          setCaptureStatus(take.mode === 'test' ? 'Scoring…' : 'Saving…')
          void finishedCapture(take)
        }
        buffer = []
        streak = 0
        return
      }
      if (test || isPassed.current || !references || current.status !== 'live' ||
        now < resumeAt.current) return
      if (row) buffer.push({ now, row })
      buffer = buffer.filter(item => now-item.now <= BUFFER_MS)
      if (now < nextCheck || queued || buffer.length < 4 || now-lastValid > TRACK_HOLD_MS) {
        if (now-lastValid > TRACK_HOLD_MS) streak = 0
        return
      }
      nextCheck = now + CHECK_MS
      submit(buffer.map(item => item.row), data => {
        if (capture.current || performance.now() < resumeAt.current) return
        setResult(data.match ?? null)
        if (data.match) setHistory(values=>[...values.slice(-23), data.match.score])
        streak = data.pass && performance.now()-lastValid <= TRACK_HOLD_MS ? streak+1 : 0
        if (streak >= 2) {
          isPassed.current = true
          setPassed(true)
          setTip('')
          callbacks.current.onPass?.()
          if (callbacks.current.onAdvance) advanceTimer=setTimeout(()=>callbacks.current.onAdvance?.(),1500)
          return
        }
        const checkTime = performance.now()
        if (data.moving) {
          if (checkTime-lastMotion > 3000) motionSince = checkTime
          lastMotion = checkTime
        }
        if (motionSince && checkTime-motionSince >= TIP_MS && data.moving && data.match) {
          setTip(data.match.handshape < data.match.location
            ? 'Match how the teacher bends and spreads their fingers.'
            : 'Start your wrist at the same height as the teacher’s.')
        }
      })
    }
    const timer = setInterval(tick, SAMPLE_MS)
    return () => {
      disposed = true
      abort.abort()
      capture.current = null
      clearInterval(timer)
      clearTimeout(watchdog)
      clearTimeout(advanceTimer)
      worker?.terminate()
    }
  }, [references, dominant, signId, test, status])

  function startCapture(mode) {
    setResult(null)
    capture.current = { mode, onTest: callbacks.current.onTest, start:performance.now()+COUNTDOWN, frames:[], label:'3' }
    setCapturing(true)
    setCaptureStatus('3')
  }

  const count = references?.counts[signId] ?? 0
  const cameraOn = ['starting','loading','live'].includes(status)
  return <section className="demo-attempt" aria-label="Live sign verification">
    <Webcam stream={tracking.stream} handsRef={tracking.handsRef} />
    <div className="demo-verdict" role="status">
      {passed ? 'Great job! Sign verified.' : (result ? `${Math.round(result.score)}% match`
        : cameraOn ? 'Keep your shoulders and signing hand in view.' : 'Enable your camera to verify the sign.')}
    </div>
    {tip && <p role="status">{tip}</p>}
    {tracking.message && <p role="alert">{tracking.message}</p>}
    <div className="demo-controls">
      {cameraOn ? <PillButton disabled={passed && Boolean(onAdvance)} onClick={() => {
        tracking.stopCamera()
        isPassed.current = false
        resumeAt.current = 0
        setPassed(false)
        setCapturing(false)
        setCaptureStatus('')
        setResult(null)
        setTip('')
      }}>Stop camera</PillButton> : <PillButton variant="primary" onClick={tracking.startCamera}>Enable camera</PillButton>}
      <PillButton onClick={() => setDebug(value=>!value)} aria-keyshortcuts="D" aria-pressed={debug}>Debug</PillButton>
      {!test && <label><input type="checkbox" checked={optional3D} onChange={e=>setOptional3D(e.target.checked)} /> Live 3D hand</label>}
      {!test && <label>Dominant hand <select value={dominant} disabled={capturing || passed} onChange={event=>{
        const side=event.target.value
        setDominant(side)
        localStorage.setItem('vaani:dominant-hand',side)
      }}><option value="right">Right</option><option value="left">Left</option></select></label>}
      {import.meta.env.DEV && allowReference && <PillButton disabled={status!=='live' || capturing || !references || count>=3 || passed}
        onClick={()=>startCapture('reference')}>Record reference ({count}/3)</PillButton>}
      {test && <PillButton disabled={status!=='live' || capturing || !references || testFull}
        onClick={()=>startCapture('test')}>Record attempt</PillButton>}
    </div>
    {captureStatus && <p className="demo-capture" role="status">{captureStatus}</p>}
    {debug && <DebugPanel {...{status,result,history,diagnostic,error}}
      source={references && (count ? `${count} personal` : 'INCLUDE')} />}
    {optional3D && <OptionalHandBoundary><div className="demo-3d"><Suspense fallback={null}>
      <PracticeHands tracking={tracking} />
    </Suspense></div></OptionalHandBoundary>}
  </section>
}

export function CheckerLab() {
  const [signId,setSign] = useState(DEMO_SIGNS[0])
  const [expected,setExpected] = useState('correct')
  const [attempts,setAttempts] = useState([])
  const correct = attempts.filter(row=>row.expected==='correct').map(row=>row.scores[signId]?.score ?? 0)
  const wrong = attempts.filter(row=>row.expected==='wrong').map(row=>row.scores[signId]?.score ?? 0)
  const low = Math.min(...correct), high = Math.max(...wrong)
  return <main className="level-page">
    <h1>Level 1 checker lab</h1>
    <div className="demo-controls">
      <label>Target sign <select value={signId} onChange={event=>{setSign(event.target.value);setAttempts([])}}>
        {DEMO_SIGNS.map(id=><option key={id} value={id}>{signs[id].name}</option>)}
      </select></label>
      <label>Attempt type <select value={expected} onChange={event=>setExpected(event.target.value)}>
        <option value="correct">Correct sign</option><option value="wrong">Wrong or different sign</option>
      </select></label>
      <span>{attempts.length}/5 attempts</span>
    </div>
    <DemoAttempt key={signId} signId={signId} test testFull={attempts.length>=5}
      onTest={scores=>setAttempts(rows=>[...rows,{scores,expected}])} />
    <table className="demo-results"><caption>Scores against each sign</caption>
      <thead><tr><th scope="col">Attempt</th>{DEMO_SIGNS.map(id=><th key={id} scope="col">{signs[id].name}</th>)}</tr></thead>
      <tbody>{attempts.map((row,i)=><tr key={i}><th scope="row">{i+1}. {row.expected}</th>
        {DEMO_SIGNS.map(id=><td key={id}>{row.scores[id] ? Math.round(row.scores[id].score)+'%' : '—'}</td>)}</tr>)}</tbody>
    </table>
    <p>{!correct.length || !wrong.length ? 'Record at least one correct and one wrong attempt for a threshold suggestion.'
      : low>high ? `Suggested threshold: ${((low+high)/2).toFixed(1)}% (default ${THRESHOLD}%).`
        : 'These scores overlap. No single threshold separates these attempts.'}</p>
    {attempts.length>0 && <PillButton onClick={()=>setAttempts([])}>Clear results</PillButton>}
  </main>
}
