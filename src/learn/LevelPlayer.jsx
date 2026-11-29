import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { generateExercises, levels, signs } from '../data/curriculum.js'
import { useProgress } from '../state/progress.js'
import { useMira } from '../state/mira.js'
import { CountUp, GlassCard, PillButton, Ring, Toast } from '../components/ui.jsx'
import { ArrowLeft, Hand, Star, Trophy } from 'lucide-react'
import { useCameraSession } from '../CameraSession.jsx'
import { RULE_SIGNS } from '../checker/signParameters.js'
import SignPreview, { preloadReplays, SignCredits } from './SignPreview.jsx'

const loadSigning = () => import('../checker/SigningAttempt.jsx')
const SigningAttempt = lazy(loadSigning)
const DemoAttempt = lazy(() => import('../checker/DemoAttempt.jsx'))
const SPEED_SECONDS_PER_SIGN = 10
const instructions = {
  watch: 'Watch the sign',
  copy: 'Copy the sign',
  recognize: 'Pick the matching word',
  recall: 'Sign this from memory',
  speed: 'Sign as many as you can',
}

function newRun(level) {
  return {
    queue: generateExercises(level, useProgress.getState().signs),
    index: 0, speedIndex: 0, answered: 0, correct: 0, xp: 0,
  }
}

function SpeedClock({ total, existing, active, saveTime, expire }) {
  const remaining = useRef(existing ?? total)
  const onExpire = useRef(expire)
  onExpire.current = expire
  const [time, setTime] = useState(remaining.current)
  useEffect(() => {
    if (!active) return
    const end = performance.now() + remaining.current * 1000
    const tick = () => {
      const seconds = Math.max(0, (end - performance.now()) / 1000)
      remaining.current = seconds
      saveTime(seconds)
      setTime(seconds)
      if (!seconds) {
        window.clearInterval(interval)
        onExpire.current()
      }
    }
    const interval = window.setInterval(tick, 100)
    return () => window.clearInterval(interval)
  }, [active, saveTime])
  return <Ring ratio={time / total} label={`${Math.ceil(time)} seconds remaining`}><span>{Math.ceil(time)}s</span></Ring>
}

function Results({ result, onContinue, onRetry }) {
  const reduced = useReducedMotion()
  return <GlassCard as="section" className="level-result" aria-label="Level results">
    {!reduced && <div className="result-burst" aria-hidden="true">{Array.from({length: 11}, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>}
    <div className="result-icon"><Trophy size={35} strokeWidth={1.5} /></div>
    <p className="level-eyebrow">Results</p>
    <h1>Level complete!</h1>
    <div className="result-stars" aria-label={`${result.stars} out of 3 stars`}>
      {[1, 2, 3].map(i => <motion.span key={i} aria-hidden="true" data-earned={i <= result.stars}
        initial={reduced || i > result.stars ? false : { opacity: 0, scale: 0.65 }}
        animate={{ opacity: 1, scale: 1 }} transition={{ delay: reduced ? 0 : (i - 1) * 0.16 }}><Star size="1em" fill="currentColor" strokeWidth={0}/></motion.span>)}
    </div>
    <dl className="result-stats">
      <div><dt>Accuracy</dt><dd>{Math.round(result.accuracy * 100)}%</dd></div>
      <div><dt>XP earned</dt><dd>+<CountUp value={result.xp} /></dd></div>
      <div><dt>{result.streakChanged ? 'Streak updated' : 'Current streak'}</dt><dd>{result.streakDays} {result.streakDays === 1 ? 'day' : 'days'}</dd></div>
    </dl>
    <PillButton variant="primary" onClick={onContinue}>Continue</PillButton>
    <PillButton onClick={onRetry}>Practice again</PillButton>
  </GlassCard>
}

export default function LevelPlayer({ level, sessions, go, onCopyPractice, onComplete }) {
  const [run, setRun] = useState(() => sessions.current[level.id] ?? newRun(level))
  const [feedback, setFeedback] = useState(() => sessions.current[level.id]?.feedback ?? null)
  const [result, setResult] = useState(null)
  const [round, setRound] = useState(0)
  const [review, setReview] = useState(false)
  const [signingState, setSigningState] = useState('ready')
  const camera = useCameraSession()
  const reduced = useReducedMotion()
  useEffect(() => {
    preloadReplays(level.signIds)
    loadSigning().then(module => module.preloadTemplates(level.signIds)).catch(() => {})
  }, [level])
  const speedTime = useRef(run.speedRemaining)
  const speedExpired = useRef(Boolean(feedback?.timeout))
  const saveSpeedTime = useCallback(value => {
    speedTime.current = value
    if (sessions.current[level.id]) sessions.current[level.id].speedRemaining = value
  }, [sessions, level.id])
  const exercise = run.queue[run.index]
  const signId = exercise?.type === 'speed' ? exercise.signIds[run.speedIndex] : exercise?.signId
  const sign = signs[signId]
  const isSpeed = exercise?.type === 'speed'
  const isCopy = exercise?.type === 'copy'
  const liveCopy = isCopy && RULE_SIGNS.includes(signId)
  const hasInlineAttempt = ['recall', 'speed'].includes(exercise?.type)
  const liveRule = liveCopy || (hasInlineAttempt && RULE_SIGNS.includes(signId))
  const completed = useProgress(state => state.levels[level.id].status === 'completed')

  function save(next) {
    sessions.current[level.id] = next
    setRun(next)
  }

  function move(next, keepClock = false) {
    setFeedback(null)
    setReview(false)
    setSigningState('ready')
    delete next.feedback
    delete next.practiceMissed
    if (!keepClock) {
      speedTime.current = undefined
      speedExpired.current = false
      delete next.speedRemaining
    }
    if (next.index < next.queue.length) {
      save(next)
      return
    }
    const summary = useProgress.getState().finishLevel(level.id, next.answered ? next.correct / next.answered : 0)
    delete sessions.current[level.id]
    camera.releasePageCamera()
    if (summary) {
      setResult({ ...summary, xp: next.xp + summary.bonus })
      useMira.getState().show('celebrate', `/level/${level.id}`)
      onComplete?.(summary)
    }
  }

  function grade(next, item, id, passed) {
    const xp = useProgress.getState().recordAttempt(id, passed, !item.retry && !next.practiceMissed)
    next.xp += xp
    next.answered += 1
    next.correct += Number(passed)
    if (!passed) {
      const retry = item.type === 'speed' ? { type: 'speed', signIds: [id] } : item
      next.queue = [...next.queue, { ...retry, retry: true }]
    }
  }

  function answer(passed, optionId) {
    if (feedback || speedExpired.current) return
    const next = { ...run }
    grade(next, exercise, signId, passed)
    const graded = { passed, optionId }
    save({ ...next, feedback: graded, speedRemaining: speedTime.current })
    setFeedback(graded)
  }

  function advance() {
    const another = isSpeed && run.speedIndex + 1 < exercise.signIds.length
    move({ ...run, index: run.index + Number(!another), speedIndex: another ? run.speedIndex + 1 : 0 }, another)
  }

  function expire() {
    if (speedExpired.current) return
    speedExpired.current = true
    const next = { ...run }
    const skipped = exercise.signIds.slice(run.speedIndex)
    next.answered += skipped.length
    if (!exercise.retry) next.queue = [...next.queue, { type: 'speed', signIds: skipped, retry: true }]
    const timedOut = { passed: false, timeout: true }
    save({ ...next, speedRemaining: 0, feedback: timedOut })
    setFeedback(timedOut)
  }

  function retry() {
    useMira.getState().dismiss()
    const next = newRun(level)
    speedTime.current = undefined
    speedExpired.current = false
    setRound(value => value + 1)
    save(next)
    setFeedback(null)
    setResult(null)
    setReview(false)
    setSigningState('ready')
  }

  function leave(action) {
    if (!result) sessions.current[level.id] = { ...run, feedback, speedRemaining: speedTime.current }
    action()
  }

  function openCopyPractice() {
    leave(() => onCopyPractice(level.id, {
      signId,
      recordAttempt(passed) {
        const pending = sessions.current[level.id]
        if (!pending || pending.index !== run.index || pending.feedback) return 0
        const xp = useProgress.getState().recordAttempt(signId, passed, !exercise.retry && !pending.practiceMissed)
        sessions.current[level.id] = { ...pending, xp: pending.xp + xp,
          answered: pending.answered + 1, correct: pending.correct + Number(passed),
          practiceMissed: !passed, feedback: passed ? { passed: true, fromCopyPractice: true } : null }
        return xp
      },
    }))
  }

  useEffect(() => {
    if (isCopy && !liveCopy) camera.releasePageCamera()
  }, [isCopy, liveCopy, camera.releasePageCamera])

  useEffect(() => {
    if (isCopy && feedback?.fromCopyPractice && sessions.current[level.id]?.feedback?.fromCopyPractice) advance()
  }, [isCopy, feedback])

  function recordVerdict({ passed }) {
    const xp = useProgress.getState().recordAttempt(signId, passed, !exercise.retry && !run.practiceMissed)
    save({ ...run, xp: run.xp + xp, answered: run.answered + 1,
      correct: run.correct + Number(passed), practiceMissed: !passed })
    return xp
  }

  function skipSign() {
    const another = isSpeed && run.speedIndex + 1 < exercise.signIds.length
    move({ ...run, answered: run.answered + Number(!run.practiceMissed),
      index: run.index + Number(!another), speedIndex: another ? run.speedIndex + 1 : 0 }, another)
  }

  function continueCourse() {
    const next = levels[levels.findIndex(item => item.id === level.id) + 1]
    go(next && useProgress.getState().levels[next.id].status !== 'locked' ? `/level/${next.id}` : '/learn')
  }

  return <main className="level-page">
    <header className="player-header">
      <PillButton onClick={() => leave(() => go('/learn'))}><ArrowLeft size={17}/> Exit</PillButton>
      <progress aria-label="Exercise progress" value={result ? 1 : run.index / run.queue.length} max="1" />
      <span>{result ? 'Finished' : `${run.index + 1} / ${run.queue.length}`}</span>
    </header>
    {result ? <Results result={result} onContinue={continueCourse} onRetry={retry} /> :
      <GlassCard as="section" className="exercise-panel">
        <div className="exercise-top">
          <p className="level-eyebrow">{level.title}{completed ? ' · Practice' : ''}{exercise.retry ? ' · Retry' : ''}</p>
          {isSpeed && <SpeedClock key={`${round}-${run.index}`} total={exercise.signIds.length * SPEED_SECONDS_PER_SIGN}
            existing={run.speedRemaining} active={!feedback && !review && camera.status === 'live'
              && (['ready', 'tracking'].includes(signingState) || (liveRule && signingState === 'fail'))} saveTime={saveSpeedTime} expire={expire} />}
        </div>
        <div className="exercise-title">
          <motion.span className="exercise-disc" layoutId={`level-disc-${level.id}`}><Hand size={25} strokeWidth={1.5}/></motion.span>
          <h1>{instructions[exercise.type]}</h1>
        </div>
        {['recall', 'speed'].includes(exercise.type) && <p className="exercise-word">{sign.name}</p>}
        {isSpeed && <p className="exercise-detail">Sign {run.speedIndex + 1} of {exercise.signIds.length}</p>}
        <div className="signing-workspace">
          {liveCopy && !feedback && <>
            <p className="sign-name">{sign.name}</p>
            <Suspense fallback={<p role="status">Preparing the checker…</p>}>
              <DemoAttempt key={run.index} signId={signId}
                onPass={() => recordVerdict({ passed: true })} onAdvance={advance} />
            </Suspense>
          </>}
          <SignPreview sign={sign} hidden={!review && !['watch', 'copy', 'recognize'].includes(exercise.type)}
            speed={review ? .5 : 1} showName={!liveCopy && exercise.type !== 'recognize'} />
          {hasInlineAttempt && liveRule && !feedback && <Suspense fallback={<p role="status">Preparing the checker…</p>}>
            <DemoAttempt key={`${run.index}-${run.speedIndex}`} signId={signId} auto
              onPass={() => recordVerdict({ passed: true })} onAdvance={advance} onState={setSigningState} />
          </Suspense>}
          {hasInlineAttempt && !liveRule && !feedback && (review
            ? <PillButton variant="primary" onClick={() => { setSigningState('ready'); setReview(false) }}>Back to signing</PillButton>
            : <Suspense fallback={<p role="status">Preparing the camera…</p>}>
              <SigningAttempt key={`${run.index}-${run.speedIndex}`} signId={signId} onVerdict={recordVerdict}
                onState={setSigningState} onAdvance={advance} onWatch={() => setReview(true)} onSkip={skipSign} />
            </Suspense>)}
        </div>
        {exercise.type === 'recognize' && <div className="answer-grid">
          {exercise.options.map(id => <motion.button key={id} className="learn-secondary" disabled={Boolean(feedback)}
            data-correct={feedback && id === signId ? true : undefined}
            data-wrong={feedback?.optionId === id && !feedback.passed ? true : undefined}
            animate={!reduced && feedback?.optionId === id && !feedback.passed ? { x: [0, -5, 5, -3, 0] } : { x: 0 }}
            onClick={() => answer(id === signId, id)}>{signs[id].name}</motion.button>)}
        </div>}
        {exercise.type === 'watch' && <button className="learn-primary" onClick={advance}>Continue</button>}
        {isCopy && !liveCopy && !feedback && <>
          <p className="exercise-detail">Check your own attempt.</p>
          <div className="player-actions">
            <button className="learn-secondary" onClick={() => answer(false)}>Try again</button>
            <button className="learn-primary" onClick={() => answer(true)}>Pass</button>
          </div>
        </>}
        {feedback && <div className="exercise-feedback" data-passed={feedback.passed}>
          <Toast success={feedback.passed}>{feedback.timeout ? (exercise.retry ? 'Time’s up.' : 'Time’s up. You’ll retry these signs at the end.')
            : feedback.passed ? 'Correct!' : exercise.type === 'recognize' ? `The answer is ${sign.name}. You’ll retry it at the end.`
              : 'You’ll retry this sign at the end.'}</Toast>
          <button className="learn-primary" onClick={() => feedback.timeout ? move({ ...run, index: run.index + 1, speedIndex: 0 }) : advance()}>Continue</button>
        </div>}
        {isCopy && !liveCopy && !feedback && <button className="practice-link" onClick={openCopyPractice}>Webcam practice</button>}
      </GlassCard>}
    <SignCredits />
  </main>
}
