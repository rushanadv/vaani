import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { LayoutGroup, MotionConfig } from 'framer-motion'
import { levels } from './data/curriculum.js'
import { useProgress } from './state/progress.js'
import { CameraSession } from './CameraSession.jsx'
import LevelMap from './learn/LevelMap.jsx'
import LevelPlayer from './learn/LevelPlayer.jsx'
import './styles.css'
import './learn/levels.css'
import './styles/tokens/index.css'
import './styles/premium.css'
import { AppShell, GlassCard, PillButton } from './components/ui.jsx'

const DrivingMode = lazy(() => import('./driving/DrivingMode.jsx'))
const SignEditor = lazy(() => import('./learn/SignEditor.jsx'))
const CheckerLab = lazy(() => import('./checker/DemoAttempt.jsx').then(module => ({ default: module.CheckerLab })))
const PracticeStudio = lazy(() => import('./PracticeStudio.jsx'))
const ReachIntro = lazy(() => import('./intro/ReachIntro.jsx'))

function ProgressDevPanel({ sessions }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    function toggle(event) {
      if (!event.repeat && !event.metaKey && !event.altKey && !event.ctrlKey && !event.shiftKey &&
        event.key.toLowerCase() === 'd' && !event.target.closest?.('input, textarea, select, [contenteditable]') &&
        location.pathname !== '/drive') setOpen(value => !value)
    }
    window.addEventListener('keydown', toggle)
    return () => window.removeEventListener('keydown', toggle)
  }, [])
  return open && <GlassCard as="aside" className="progress-dev" aria-label="Progress developer tools">
    <PillButton onClick={() => { if (window.confirm('Reset all learning progress?')) { sessions.current = {}; useProgress.getState().reset(); window.location.assign('/learn') } }}>Reset progress</PillButton>
    <PillButton onClick={() => useProgress.getState().addXP(30)}>Add 30 XP</PillButton>
    <PillButton onClick={() => useProgress.getState().unlockAll()}>Unlock all levels</PillButton>
  </GlassCard>
}

function routePath(path) {
  return path.replace(/\/+$/, '') || '/'
}

export default function App() {
  const [path, setPath] = useState(() => routePath(location.pathname))
  const [reachArrival, setReachArrival] = useState(false)
  const sessions = useRef({})
  const mapScroll = useRef(null)
  const copyPractice = useRef(null)
  const level = levels.find(level => path === `/level/${level.id}`)
  const status = useProgress(state => level ? state.levels[level.id].status : null)

  useEffect(() => {
    const update = () => {
      const next = routePath(location.pathname)
      if (next !== location.pathname) history.replaceState(history.state, '', next + location.search + location.hash)
      if (next !== '/learn') setReachArrival(false)
      setPath(next)
    }
    update()
    const syncDay = () => useProgress.getState().syncDay()
    history.scrollRestoration = 'manual'
    syncDay()
    const timer = window.setInterval(syncDay, 60_000)
    window.addEventListener('popstate', update)
    window.addEventListener('focus', syncDay)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('popstate', update)
      window.removeEventListener('focus', syncDay)
    }
  }, [])

  function go(next, state = null) {
    if (next === path) return
    if (path === '/learn') mapScroll.current = window.scrollY
    if (next !== '/learn') setReachArrival(false)
    history.pushState(state, '', next)
    window.scrollTo(0, 0)
    setPath(next)
  }

  function openCopyPractice(levelId, exercise) {
    const id = (copyPractice.current?.id ?? 0) + 1
    copyPractice.current = { id, levelId, exercise }
    go('/practice', { copyPracticeId: id })
  }

  let screen
  if (path === '/') {
    screen = <Suspense fallback={<p className="learn-loading">Loading…</p>}>
      <ReachIntro onContinue={() => {
        mapScroll.current = 0
        setReachArrival(true)
        go('/learn')
      }} />
    </Suspense>
  } else if (path === '/editor') {
    screen = <Suspense fallback={<p className="learn-loading">Loading sign editor…</p>}>
      <SignEditor onBack={() => go('/learn')} />
    </Suspense>
  } else if (path === '/drive') {
    screen = <Suspense fallback={<p className="learn-loading">Loading Drive mode…</p>}>
      <DrivingMode onBack={() => go('/learn')} sessions={sessions} go={go} />
    </Suspense>
  } else if (import.meta.env.DEV && path === '/dev/checker') {
    screen = <Suspense fallback={<p className="learn-loading">Loading checker lab…</p>}><CheckerLab /></Suspense>
  } else if (path === '/practice') {
    const copy = history.state?.copyPracticeId === copyPractice.current?.id ? copyPractice.current : null
    screen = <Suspense fallback={<p className="learn-loading">Loading webcam practice…</p>}>
      <PracticeStudio key={copy?.id ?? 'free'} copyExercise={copy?.exercise}
        onBack={() => go(copy ? `/level/${copy.levelId}` : '/learn')} />
    </Suspense>
  } else if (level && status !== 'locked') {
    screen = <LevelPlayer key={level.id} level={level} sessions={sessions} go={go} onCopyPractice={openCopyPractice} />
  } else {
    screen = <LevelMap go={go} sessions={sessions} reachArrival={reachArrival && path === '/learn'}
      scrollPosition={mapScroll.current} saveScroll={value => { mapScroll.current = value }} />
  }

  return <MotionConfig reducedMotion="user">
    <CameraSession path={path}>
      <LayoutGroup><AppShell path={path} go={go}>{screen}</AppShell></LayoutGroup>
    </CameraSession>
    {import.meta.env.DEV && path === '/learn' && <ProgressDevPanel sessions={sessions} />}
  </MotionConfig>
}
