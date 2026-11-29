import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, animate, motion, useReducedMotion } from 'framer-motion'
import { BookOpen, Check, CircleAlert, Flame, Gamepad2, Hand, MousePointer2, Settings, Sparkles, X } from 'lucide-react'
import { useCameraSession } from '../CameraSession.jsx'
import { useProgress } from '../state/progress.js'
import { levels } from '../data/curriculum.js'
import HandNavigation from '../navigation/HandNavigation.jsx'
import { useMira } from '../state/mira.js'
import Mira from './Mira.jsx'

export const CINEMATIC_EASE = [0.22, 1, 0.36, 1]

export function CountUp({ value }) {
  const text = useRef(null), shown = useRef(0)
  const reduced = useReducedMotion()
  useEffect(() => {
    if (reduced) { shown.current = value; if (text.current) text.current.textContent = value; return }
    const controls = animate(shown.current, value, { duration: .48, onUpdate(number) {
      shown.current = number
      if (text.current) text.current.textContent = Math.round(number)
    } })
    return () => controls.stop()
  }, [reduced, value])
  return <span ref={text} aria-label={String(value)} />
}

export function Ring({ ratio, children, label }) {
  return <span className="learn-ring" aria-label={label} role={label ? 'img' : undefined}>
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <circle className="ring-track" cx="20" cy="20" r="17" />
      <circle className="ring-fill" cx="20" cy="20" r="17" pathLength="1"
        strokeDasharray={`${Math.max(0, Math.min(1, ratio))} 1`} />
    </svg>
    {children}
  </span>
}

export function GlassCard({ as: Tag = 'div', className = '', ...props }) {
  return <Tag {...props} className={`glass-card ${className}`} />
}

export function PillButton({ variant = 'secondary', className = '', href, ...props }) {
  const Tag = href ? 'a' : 'button'
  return <Tag {...props} {...(href ? { href } : { type: 'button' })} className={`pill pill--${variant} ${className}`} />
}

export function StatChip({ icon: Icon, children, tone, burst }) {
  return <div className="stat-chip" data-tone={tone}>
    {Icon && <Icon size={16} strokeWidth={1.9} aria-hidden="true" />}
    {children}
    {burst != null && <motion.span className="xp-burst" key={burst} aria-hidden="true"
      initial={{ opacity: 0, scale: .3 }} animate={{ opacity: [0, .85, 0], scale: [0.3, 1.5, 2] }} transition={{ duration: .55 }}>
      <Sparkles size={17} />
    </motion.span>}
  </div>
}

export function SectionTitle({ label, title, children }) {
  return <div className="section-title">
    {label && <p className="mono-label">{label}</p>}
    <h1>{title}</h1>
    {children}
  </div>
}

export function Modal({ title, onClose, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => { if (dialog.open) dialog.close() }
  }, [])
  return <dialog ref={ref} className="level-card" aria-label={title}
    onCancel={event => { event.preventDefault(); onClose() }} onClick={event => { if (event.target === ref.current) onClose() }}>
    <GlassCard className="level-card-content">
      <PillButton className="icon-pill close-pill" aria-label="Close level details" onClick={onClose}><X size={18} /></PillButton>
      {children}
    </GlassCard>
  </dialog>
}

export function Toast({ children, success = true }) {
  const Icon = success ? Check : CircleAlert
  return children && <div className="app-toast glass-card" role="status"><Icon size={16} aria-hidden="true" />{children}</div>
}

function Atmosphere() {
  const [paused, setPaused] = useState(document.hidden)
  useEffect(() => {
    const update = () => setPaused(document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return <div className="app-atmosphere" data-paused={paused} aria-hidden="true">
    <i className="light-rays" />
    {[0,1,2,3,4].map(i => <i className="ambient-petal" key={i} style={{ '--i': i }} />)}
    <i className="film-grain" />
  </div>
}

function SettingsMenu({ path, link, camera, miraEnabled, toggleMira }) {
  const panel = useRef(null)
  useEffect(() => {
    panel.current.open = false
  }, [path])
  useEffect(() => {
    function outside(event) {
      if (!panel.current.contains(event.target)) panel.current.open = false
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])
  return <details className="app-settings" ref={panel} onKeyDown={event => {
    if (event.key === 'Escape' && panel.current.open) {
      panel.current.open = false
      panel.current.querySelector('summary').focus()
    }
  }}>
    <summary className="pill" aria-label="Settings"><Settings size={20} aria-hidden="true" /></summary>
    <GlassCard className="app-settings-items">
      <a href="/drive" onClick={link('/drive')} aria-current={path === '/drive' ? 'page' : undefined}><Gamepad2 size={18} />Drive</a>
      <button type="button" aria-label="Hand navigation" aria-pressed={camera.navigation} onClick={camera.toggleNavigation}>
        <MousePointer2 size={18} />Hand navigation {camera.navigation && <Check size={16} />}
      </button>
      <button type="button" aria-label="Mira guide" aria-pressed={miraEnabled} onClick={toggleMira}>
        <Sparkles size={18} />Mira {miraEnabled && <Check size={16} />}
      </button>
    </GlassCard>
  </details>
}

export function AppShell({ path, go, children }) {
  const camera = useCameraSession()
  const miraEnabled = useMira(state => state.enabled)
  const toggleMira = useMira(state => state.toggle)
  const progress = useProgress(state => state.levels)
  const xp = useProgress(state => state.totalXP)
  const level = useProgress(state => state.playerLevel)
  const streak = useProgress(state => state.streakDays)
  const today = useProgress(state => state.todayXP)
  const goal = useProgress(state => state.dailyGoalXP)
  const reduced = useReducedMotion()
  const previous = useRef(xp)
  const [burst, setBurst] = useState(null)
  const intro = path === '/'
  useEffect(() => {
    if (xp > previous.current && !reduced) setBurst(xp)
    previous.current = xp
  }, [xp, reduced])
  const completed = levels.filter(item => progress[item.id]?.status === 'completed').length
  const link = target => event => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    if (path === target && target === '/learn') window.scrollTo(0, 0)
    else go(target)
  }
  return <div className="app-root" data-page={path}>
    <Atmosphere />
    <header className={`app-top${intro ? ' app-top--intro' : ''}`}>
      {!intro && <div className="depth-ruler" role="progressbar" aria-label="Course progress" aria-valuemin={0} aria-valuemax={levels.length} aria-valuenow={completed}>
        <span>COURSE DEPTH <strong>{String(completed).padStart(2,'0')} / {levels.length}</strong></span>
        <i><b style={{ '--depth': completed / levels.length }} /></i>
      </div>}
      <div className="app-top-inner">
        <a className="app-brand" href="/" onClick={link('/')} aria-label="Vaani"><img src={`${import.meta.env.BASE_URL}brand/vaani-logo.png`} alt="" /></a>
        {intro ? <a className="app-intro-skip" href="/learn" onClick={link('/learn')}>Skip</a> : <>
        <nav aria-label="Main navigation" className="app-links">
          <PillButton href="/learn" aria-current={path === '/learn' || path.startsWith('/level/') ? 'page' : undefined} onClick={link('/learn')}><BookOpen size={16} />Learn</PillButton>
          <PillButton href="/practice" aria-current={path === '/practice' ? 'page' : undefined} onClick={link('/practice')}><Hand size={16} />Practice</PillButton>
        </nav>
        <div className="app-stats">
          <StatChip>Level {level}</StatChip>
          <StatChip icon={Sparkles} tone="jade" burst={burst}><CountUp value={xp} /> XP</StatChip>
          <StatChip icon={Flame} tone="blush"><span aria-label={`${streak} day streak`}>{streak}</span></StatChip>
          <StatChip><Ring ratio={today / goal} label={`Daily goal ${today} of ${goal} XP`}><span>{Math.min(100, Math.round(today / goal * 100))}%</span></Ring></StatChip>
          <SettingsMenu {...{ path, link, camera, miraEnabled, toggleMira }} />
        </div>
        </>}
      </div>
    </header>
    <AnimatePresence mode="popLayout">
      <motion.div className="app-content" data-screen-path={path} key={path}
        initial={reduced ? false : { opacity: 0, y: 12, scale: 1.012, filter: 'blur(7px)' }}
        animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)', transitionEnd: { filter: 'none', transform: 'none' } }}
        exit={reduced ? undefined : { opacity: 0, scale: .99, transition: { duration: .24 } }}
        transition={{ duration: reduced ? 0 : .6, ease: CINEMATIC_EASE }}>{children}</motion.div>
    </AnimatePresence>
    {camera.navigation && !intro && <HandNavigation camera={camera} path={path} />}
    {!intro && path !== '/drive' && <footer className="app-tagline">Every hand has a voice</footer>}
    <Mira path={path} />
  </div>
}
