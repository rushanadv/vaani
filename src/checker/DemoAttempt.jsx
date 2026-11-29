import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useCameraSession } from '../CameraSession.jsx'
import { PillButton } from '../components/ui.jsx'
import { FINGER_LANDMARKS } from '../fingerLandmarks.js'
import { samplePose } from '../practiceTracking.js'
import { signs } from '../data/curriculum.js'
import { SAMPLE_MS } from './features.js'
import { createAttempt, extractFrame, extractMovement, PARAMETERS, RULE_SIGNS, summarizeAttempt, TRACK_HOLD_MS } from './signParameters.js'
import { checkAttempt, describeRule, liveChecks, loadRule, readable, RULE_FIELDS } from './signRules.js'
import './demo.css'

const PracticeHands = lazy(() => import('../PracticeHands.jsx'))
const EDGES = [...Object.values(FINGER_LANDMARKS).flatMap(chain => chain.slice(1).map((to,i) => [chain[i],to])),
  [0,1], [0,5], [5,9], [9,13], [13,17], [17,0]]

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

function currentFrame(tracking, now) {
  const pose = tracking.bodyRef.current
  if (!pose?.filteredBody || now-pose.receivedMs > TRACK_HOLD_MS) return null
  const point = ({x,y,z}) => [x,y,z]
  const hands = Object.fromEntries(Object.entries(tracking.handsRef.current).flatMap(([side,hand]) =>
    now-hand.receivedMs <= TRACK_HOLD_MS
      ? [[side.toLowerCase(),{ world:hand.worldLandmarks.map(point), image:hand.imageLandmarks.map(point) }]] : []))
  return extractFrame({ hands,body:pose.filteredBody,bodyWorld:pose.filteredBodyWorld },pose.aspect)
}

function ParameterChecks({ checks }) {
  return <ul className="parameter-checks" aria-label="Sign parameters">
    {Object.entries(PARAMETERS).map(([key,name])=><li key={key} data-check={checks?.[key]}>
      <span aria-hidden="true">{checks?.[key] === 'match' ? '✓' : checks?.[key] === 'close' ? '≈' : checks?.[key] === 'wrong' ? '×' : '○'}</span>
      {name}<small>{checks?.[key] ?? 'waiting'}</small>
    </li>)}
  </ul>
}

function handCells(hand, isLive) {
  return [hand?.handshape, isLive ? hand?.zone : hand && `${readable(hand.start)} → ${readable(hand.end)}`,
    hand?.movement, hand?.palm].map((value,index)=><td key={index}>{readable(value)}</td>)
}

function DebugPanel({ status, diagnostic, error, rule, dominant, result }) {
  const main = diagnostic.roles?.dominant ?? dominant
  const other = main==='left' ? 'right' : 'left'
  const pattern = diagnostic.comparison ?? result
  const target = pattern?.target ?? rule
  const targetMain = pattern?.swapped ? other : main
  const targetOther = targetMain==='left' ? 'right' : 'left'
  return <aside className="demo-debug" aria-label="Checker debug">
    <dl>
      <div><dt>Camera running</dt><dd>{diagnostic.camera ? 'Yes' : 'No'} ({status})</dd></div>
      <div><dt>MediaPipe FPS</dt><dd>{diagnostic.fps?.toFixed(1) ?? '—'}</dd></div>
      <div><dt>Hands detected</dt><dd>{diagnostic.hands || 'None'}{diagnostic.raw && <small>Raw {diagnostic.raw}</small>}</dd></div>
      <div><dt>Pose detected</dt><dd>{diagnostic.pose ? 'Yes' : 'No'}</dd></div>
      <div><dt>Checker calls</dt><dd>{diagnostic.calls ?? 0}</dd></div>
      <div><dt>Rule status</dt><dd>{readable(rule?.status)}</dd></div>
      <div><dt>Latest verdict</dt><dd>{result ? result.pass ? 'Verified' : 'Try again' : '—'}</dd></div>
      <div><dt>Last error</dt><dd>{error || diagnostic.error || 'None'}</dd></div>
    </dl>
    <div className="parameter-table"><table className="demo-results"><caption>Live parameters and targets</caption>
      <thead><tr><th scope="col">Hand</th>{Object.values(PARAMETERS).map(value=><th scope="col" key={value}>{value}</th>)}</tr></thead>
      <tbody>
        <tr><th scope="row">Live {targetMain}</th>{handCells(diagnostic.live?.[targetMain],true)}</tr>
        <tr><th scope="row">Target dominant</th>{handCells(target?.dominant,false)}</tr>
        <tr><th scope="row">Live {targetOther}</th>{handCells(diagnostic.live?.[targetOther],true)}</tr>
        <tr><th scope="row">Target other</th>{handCells(target?.other,false)}</tr>
      </tbody>
    </table></div>
  </aside>
}

function useRule(signId) {
  const [rule,setRule] = useState(null)
  const [error,setError] = useState('')
  useEffect(() => {
    const abort = new AbortController()
    loadRule(signId,abort.signal).then(value=>{ if (!abort.signal.aborted) setRule(value) })
      .catch(error=>{ if (!abort.signal.aborted) setError(error.message) })
    return () => abort.abort()
  },[signId])
  return {rule:rule?.signId===signId ? rule : null,setRule,error}
}

function RuleEditor({ rule, onSave, signId, showVideo }) {
  const [draft,setDraft] = useState(rule)
  const [message,setMessage] = useState('')
  const [saving,setSaving] = useState(false)
  function handFields(role) {
    const hand = draft[role] ?? draft.dominant
    return <fieldset><legend>{role==='dominant' ? 'Dominant hand' : 'Other hand'}</legend>
      {Object.entries(RULE_FIELDS).map(([field,choices])=><label key={field}>{PARAMETERS[field] ?? field}
        <select value={hand[field]} onChange={event=>setDraft(value=>({ ...value,useTakeVariants:false,[role]:{ ...hand,[field]:event.target.value } }))}>
          {choices.map(choice=><option key={choice} value={choice}>{readable(choice)}</option>)}
        </select>
      </label>)}
    </fieldset>
  }
  async function save() {
    setSaving(true)
    try {
      const response = await fetch('/__checker/rule', { method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({ ...draft,other:draft.hands==='both' ? draft.other ?? draft.dominant : undefined }) })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error)
      onSave(payload)
      setMessage('Confirmed rule saved. This checker now uses the saved values.')
    } catch (error) { setMessage(error.message) }
    finally { setSaving(false) }
  }
  return <details className="rule-editor" open>
    <summary>Review {signs[signId].name} rules · {rule.status}</summary>
    <div className={showVideo ? 'rule-editor-grid' : undefined}>
      {showVideo && <video src={signs[signId].videoUrl} poster={signs[signId].posterUrl} muted loop playsInline controls aria-label="Reference sign video" />}
      <div>
        <p>{describeRule({ ...draft,other:draft.other ?? draft.dominant })}</p>
        <label>Hands used <select value={draft.hands} onChange={event=>setDraft(value=>({ ...value,useTakeVariants:false,hands:event.target.value }))}>
          <option value="one">One</option><option value="both">Both</option>
        </select></label>
        {handFields('dominant')}
        {draft.hands==='both' && handFields('other')}
        <label><input type="checkbox" checked={draft.useTakeVariants}
          onChange={event=>setDraft(value=>({ ...value,useTakeVariants:event.target.checked }))} /> Accept takes with compatible hand count and shapes</label>
        <details><summary>What the reference takes showed</summary>
          <ol>{rule.takes?.map(take=><li key={take.take}>{describeRule(take)}</li>)}</ol>
        </details>
        <PillButton onClick={save} disabled={saving}>Confirm and save rule</PillButton>
        {message && <p role="status">{message}</p>}
      </div>
    </div>
  </details>
}

export default function DemoAttempt({ signId, onPass, onAdvance, onState, auto = false, test = false, onTest }) {
  const tracking = useCameraSession()
  const latest = useRef(tracking)
  latest.current = tracking
  const callbacks = useRef({})
  callbacks.current = { onPass,onAdvance,onState,onTest }
  const { status,demoTrackingRef,releasePageCamera } = tracking
  const { rule,setRule,error } = useRule(signId)
  const [debug,setDebug] = useState(true)
  const [optional3D,setOptional3D] = useState(false)
  const [dominant,setDominant] = useState(() => localStorage.getItem('vaani:dominant-hand')==='left' ? 'left' : 'right')
  const [result,setResult] = useState(null)
  const [checks,setChecks] = useState(null)
  const [diagnostic,setDiagnostic] = useState({})
  const [stage,setStage] = useState('ready')
  const checkerCalls = useRef(0)
  const [armed,setArmed] = useState(false)
  const armedAt = useRef(0)
  const passed = useRef(false)
  const cameraOn = ['starting','loading','live'].includes(status)

  useEffect(() => {
    demoTrackingRef.current = true
    return () => {
      demoTrackingRef.current = false
      releasePageCamera()
    }
  },[demoTrackingRef,releasePageCamera])

  useEffect(() => {
    if (auto && latest.current.status==='off') latest.current.startCamera()
  },[auto])

  useEffect(() => { callbacks.current.onState?.(stage) },[stage])

  useEffect(() => {
    function toggle(event) {
      if (event.key.toLowerCase()==='d' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey &&
          !event.target.closest?.('input,textarea,select,[contenteditable]')) setDebug(value=>!value)
    }
    window.addEventListener('keydown',toggle)
    return () => window.removeEventListener('keydown',toggle)
  },[])

  useEffect(() => {
    const attempt = createAttempt()
    let stamp = -1, lastHud = 0, advance, observation = null, lastObservation = -Infinity
    let currentStage = 'ready', rearmAt = 0
    function show(next) {
      if (currentStage===next) return
      currentStage = next
      setStage(next)
    }
    const timer = setInterval(() => {
      const current = latest.current
      const now = performance.now()
      const body = current.bodyRef.current
      const hands = Object.values(current.handsRef.current)
      const newest = Math.max(-1,...hands.filter(hand=>hand.detected).map(hand=>hand.receivedMs))
      const collected = newest>stamp && newest+TRACK_HOLD_MS>=now
      if (collected) {
        stamp = newest
        observation = currentFrame(current,now)
        lastObservation = now
      }
      if (rule && status==='live' && !passed.current && (!test || armed) && now>=rearmAt) {
        const wasActive = Boolean(attempt.live)
        const completed = attempt.step(collected ? observation : null,now)
        if (!wasActive && attempt.live) {
          setResult(null)
          show('tracking')
        }
        if (test && !attempt.live && !completed && now-armedAt.current > 5000) {
          const verdict = checkAttempt(null,rule)
          checkerCalls.current++
          setChecks(verdict.checks)
          setResult({ ...verdict,tip:'No signing movement was detected.' })
          callbacks.current.onTest?.({ ...verdict,tip:'No signing movement was detected.' })
          setArmed(false)
          show('ready')
        }
        if (completed) {
          const summary = summarizeAttempt(completed,dominant)
          const verdict = checkAttempt(summary,rule)
          checkerCalls.current++
          setChecks(verdict.checks)
          setResult(verdict)
          if (test) {
            callbacks.current.onTest?.({ ...verdict, summary })
            setArmed(false)
            show('ready')
          } else if (verdict.pass) {
            passed.current = true
            show('success')
            callbacks.current.onPass?.()
            if (callbacks.current.onAdvance) advance=setTimeout(()=>callbacks.current.onAdvance?.(),1500)
          } else {
            show('fail')
            rearmAt = now+550
          }
        }
      }
      if (now-lastHud>=180) {
        lastHud=now
        const summary = attempt.live && summarizeAttempt(attempt.live,dominant)
        const comparison = summary && rule && liveChecks(summary,rule)
        if (comparison) setChecks(comparison.checks)
        const live = Object.fromEntries(Object.entries(now-lastObservation <= TRACK_HOLD_MS ? observation ?? {} : {}).map(([side, hand])=>
          [side,{ ...hand,movement:extractMovement((attempt.live ?? []).flatMap(row=>row[side]?.raised?[row[side].xyz]:[])) }]))
        setDiagnostic({
          live,roles:summary?.sides,comparison,calls:checkerCalls.current,
          camera:Boolean(current.stream?.getVideoTracks().some(track=>track.readyState==='live')),
          fps:current.metricsRef.current.inference.fps,
          raw:current.metricsRef.current.raw?.join(', '),
          hands:hands.filter(hand=>now-hand.receivedMs<=TRACK_HOLD_MS)
            .map(hand=>`${hand.side} ${Math.round(hand.score*100)}%${hand.detected?'':' (held)'}`).join(', '),
          pose:Boolean(body && !body.error && now-body.receivedMs<=TRACK_HOLD_MS),
          error:current.message || body?.error || current.metricsRef.current.lastError,
        })
      }
    },SAMPLE_MS)
    return () => { clearInterval(timer); clearTimeout(advance) }
  },[rule,dominant,status,test,armed])

  function reset() {
    passed.current=false
    setArmed(false)
    setResult(null)
    setChecks(null)
    setStage('ready')
  }

  const statusLine = stage==='success' ? 'Great job! Sign verified.' : stage==='tracking' ? 'Tracking your sign…'
    : result && !result.pass ? result.tip : cameraOn ? (test && !armed ? 'Record an attempt when ready.' : 'Keep your shoulders and signing hand in view.')
      : 'Enable your camera to verify the sign.'
  return <section className="demo-attempt" aria-label="Live sign verification">
    <Webcam stream={tracking.stream} handsRef={tracking.handsRef} />
    <div className="demo-verdict" role="status">{statusLine}</div>
    <ParameterChecks checks={checks} />
    {(tracking.message || error) && <p role="alert">{tracking.message || error}</p>}
    <div className="demo-controls">
      {cameraOn ? <PillButton disabled={stage==='success' && Boolean(onAdvance)} onClick={()=>{tracking.stopCamera();reset()}}>Stop camera</PillButton>
        : <PillButton variant="primary" onClick={()=>{reset();tracking.startCamera()}}>Enable camera</PillButton>}
      <PillButton onClick={()=>setDebug(value=>!value)} aria-keyshortcuts="D" aria-pressed={debug}>Debug</PillButton>
      {!test && <label><input type="checkbox" checked={optional3D} onChange={e=>setOptional3D(e.target.checked)} /> Live 3D hand</label>}
      <label>Dominant hand <select value={dominant} disabled={armed || stage==='tracking' || stage==='success'} onChange={event=>{
        setDominant(event.target.value)
        localStorage.setItem('vaani:dominant-hand',event.target.value)
      }}><option value="right">Right</option><option value="left">Left</option></select></label>
      {import.meta.env.DEV && !test && <a href={`/dev/checker?sign=${signId}`}>Review sign rule</a>}
      {test && <PillButton disabled={status!=='live' || armed || !rule} onClick={()=>{setChecks(null);setResult(null);armedAt.current=performance.now();setArmed(true)}}>
        {armed?'Listening…':'Record attempt'}
      </PillButton>}
    </div>
    {debug && <DebugPanel {...{status,diagnostic,error,rule,dominant,result}} />}
    {optional3D && <OptionalHandBoundary><div className="demo-3d"><Suspense fallback={null}>
      <PracticeHands tracking={tracking} />
    </Suspense></div></OptionalHandBoundary>}
    {import.meta.env.DEV && test && rule && <RuleEditor rule={rule} signId={signId} onSave={setRule} showVideo />}
  </section>
}

export function CheckerLab() {
  const [signId,setSign] = useState(() => {
    const selected = new URLSearchParams(location.search).get('sign')
    return RULE_SIGNS.includes(selected) ? selected : RULE_SIGNS[0]
  })
  const [attempts,setAttempts] = useState([])
  return <main className="level-page">
    <h1>Sign parameter checker lab</h1>
    <div className="demo-controls">
      <label>Target sign <select value={signId} onChange={event=>{setSign(event.target.value);setAttempts([])}}>
        {RULE_SIGNS.map(id=><option key={id} value={id}>{signs[id].name}</option>)}
      </select></label>
      {attempts.length>0 && <PillButton onClick={()=>setAttempts([])}>Clear results</PillButton>}
    </div>
    <DemoAttempt key={signId} signId={signId} test onTest={verdict=>setAttempts(rows=>[...rows,verdict])} />
    <div className="parameter-table"><table className="demo-results"><caption>Recorded attempts</caption>
      <thead><tr><th scope="col">Attempt</th>{Object.values(PARAMETERS).map(value=><th scope="col" key={value}>{value}</th>)}<th scope="col">Feedback</th></tr></thead>
      <tbody>{attempts.map(({pass,checks,tip,summary},i)=><tr key={i}><th scope="row">{i+1}. {pass?'Pass':'Fail'}</th>
        {Object.keys(PARAMETERS).map(key=><td key={key} data-check={checks[key]}>{checks[key]}</td>)}
        <td>{tip ?? 'Verified'}{summary && <details><summary>Observed parameters</summary>{describeRule(summary)}</details>}</td></tr>)}</tbody>
    </table></div>
  </main>
}
