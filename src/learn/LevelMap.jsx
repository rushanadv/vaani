import { useLayoutEffect, useRef, useState, useEffect } from 'react'
import { animate, motion, useReducedMotion, useScroll } from 'framer-motion'
import { course, levels, signs } from '../data/curriculum.js'
import { SignCredits } from './SignPreview.jsx'
import { useProgress } from '../state/progress.js'

const icons = {
  wave: '✦', numbers: '#', people: '♧', heart: '♥', review: '↻',
}

export function CountUp({ value }) {
  const text = useRef(null)
  const displayed = useRef(0)
  const reduced = useReducedMotion()
  useEffect(() => {
    if (reduced) {
      displayed.current = value
      text.current.textContent = value
      return
    }
    const controls = animate(displayed.current, value, {
      duration: 0.55,
      onUpdate(number) {
        displayed.current = number
        if (text.current) text.current.textContent = Math.round(number)
      },
    })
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

export function Stars({ count }) {
  return <span className="learn-stars" aria-label={`${count} out of 3 stars`}>
    {[1, 2, 3].map(i => <span key={i} aria-hidden="true" data-earned={i <= count}>★</span>)}
  </span>
}

function DiscIcon({ level, locked, chapter }) {
  if (locked) return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="5" y="10" width="14" height="11" rx="3" /><path d="M8 10V7a4 4 0 018 0v3M12 14v3" /></svg>
  if (level.type === 'checkpoint') return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M8 3h8v7a4 4 0 11-8 0zm0 2H4v2a4 4 0 004 4m8-6h4v2a4 4 0 01-4 4m-4 3v5m-5 2h10" /></svg>
  return <span aria-hidden="true">{icons[level.type] ?? icons[chapter.icon]}</span>
}

function ProgressBar() {
  const xp = useProgress(state => state.totalXP)
  const level = useProgress(state => state.playerLevel)
  const streak = useProgress(state => state.streakDays)
  const today = useProgress(state => state.todayXP)
  const goal = useProgress(state => state.dailyGoalXP)
  return <div className="learn-metrics">
    <span><small>Player</small> Level {level}</span>
    <span><i aria-hidden="true">✦</i> <CountUp value={xp} /> XP</span>
    <span><svg className="streak-flame" aria-hidden="true" viewBox="0 0 24 24"><path d="M13 2c1 5-3 6-3 10 0 1 .5 2 2 2 1.3 0 2.5-1.6 2.5-3.5 2.2 1.4 3.5 3.5 3.5 6a6 6 0 0 1-12 0C6 10 12 8 13 2Z" /></svg> {streak} {streak === 1 ? 'day' : 'days'}</span>
    <Ring ratio={today / goal} label={`Daily goal ${today} of ${goal} XP`}><span>{Math.min(100, Math.floor(today / goal * 100))}%</span></Ring>
  </div>
}

function ChapterPath({ chapter, statuses, onSelect, current, focus }) {
  const track = useRef(null)
  const reduced = useReducedMotion()
  const { scrollYProgress } = useScroll({ target: track, offset: ['start end', 'end 65%'] })
  const sequence = chapter.levels
  const center = index => index % 2 ? 277 : 143
  return <section className="learn-chapter" style={{ '--accent': chapter.accent }} aria-labelledby={chapter.id}>
    <div className="chapter-banner">
      <span className="chapter-icon" aria-hidden="true">{icons[chapter.icon]}</span>
      <div><p>{chapter.subtitle}</p><h2 id={chapter.id}>{chapter.title}</h2></div>
    </div>
    <div className="chapter-track" ref={track}>
      <svg className="level-trail" viewBox={`0 0 420 ${sequence.length * 124}`} preserveAspectRatio="none" aria-hidden="true">
        {sequence.slice(1).map(({ id }, index) => {
          const top = index * 124 + 62, bottom = top + 124
          const path = `M ${center(index)} ${top} C ${center(index)} ${top + 65} ${center(index + 1)} ${bottom - 65} ${center(index + 1)} ${bottom}`
          return <path key={id} d={path} className={statuses[sequence[index].id].status === 'completed' ? 'trail-completed' : 'trail-upcoming'} />
        })}
        {!reduced && <motion.path className="trail-highlight" pathLength={scrollYProgress} d={sequence.map((_, i) => {
          const x = center(i), y = i * 124 + 62
          return i ? `C ${center(i - 1)} ${y - 59} ${x} ${y - 65} ${x} ${y}` : `M ${x} ${y}`
        }).join(' ')} />}
      </svg>
      {sequence.map((level, index) => {
        const status = statuses[level.id]
        return <div className="level-stop" key={level.id} style={{ '--spot': `${center(index) / 420 * 100}%` }}>
          <button className="level-disc" id={`node-${level.id}`} ref={level.id === current ? focus : undefined}
            data-status={status.status} data-type={level.type} aria-current={level.id === current ? 'step' : undefined}
            aria-label={`${level.title}, ${status.status}`} onClick={() => onSelect(level)}>
            <span className="level-disc-glyph"><DiscIcon level={level} locked={status.status === 'locked'} chapter={chapter} /></span>
            {status.status === 'completed' && <Stars count={status.bestStars} />}
          </button>
          <span className="level-caption">{level.type === 'learn' ? `Level ${levels.indexOf(level) + 1}` : level.type === 'review' ? 'Review' : `Level ${levels.indexOf(level) + 1} · Checkpoint`}</span>
        </div>
      })}
    </div>
  </section>
}

function LevelCard({ level, status, onClose, onStart, resumable }) {
  const dialog = useRef(null)
  useLayoutEffect(() => {
    const modal = dialog.current
    modal.showModal()
    return () => { if (modal.open) modal.close() }
  }, [])
  return <dialog ref={dialog} className="level-card" aria-labelledby="level-card-title" onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === dialog.current) onClose() }}>
    <motion.div className="level-card-content" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <button className="learn-close" onClick={onClose} aria-label="Close level details">×</button>
      <small>{level.type}</small>
      <h2 id="level-card-title">{level.title}</h2>
      <p>{level.signIds.map(id => signs[id].name).join(', ')}</p>
      <Stars count={status.bestStars} />
      {status.status === 'locked' && <p>Finish the previous level to unlock this one.</p>}
      <button className="learn-primary" disabled={status.status === 'locked'} onClick={() => onStart(level.id)}>
        {status.status === 'locked' ? 'Locked' : resumable ? 'Resume' : status.status === 'completed' ? 'Replay' : 'Start'}
      </button>
    </motion.div>
  </dialog>
}

export default function LevelMap({ go, scrollPosition, saveScroll, sessions }) {
  const statuses = useProgress(state => state.levels)
  const current = levels.find(level => statuses[level.id].status === 'available')?.id ?? levels.at(-1).id
  const [selected, setSelected] = useState(null)
  const currentNode = useRef(null)
  useLayoutEffect(() => {
    if (Number.isFinite(scrollPosition)) window.scrollTo(0, scrollPosition)
    else currentNode.current?.scrollIntoView({ block: 'center' })
  }, [scrollPosition])
  function open(url) {
    saveScroll(window.scrollY)
    go(url)
  }
  return <main className="learn-page">
    <header className="learn-nav">
      <div className="learn-nav-inner">
        <a className="learn-brand" href="/learn" onClick={event => { event.preventDefault(); window.scrollTo(0, 0) }}><span aria-hidden="true">✦</span> Hand Mirror</a>
        <ProgressBar />
        <nav aria-label="Practice navigation">
          <a href="/practice" onClick={event => { event.preventDefault(); open('/practice') }}>Free Practice</a>
          <a href="/drive" onClick={event => { event.preventDefault(); open('/drive') }}>Drive mode</a>
        </nav>
      </div>
    </header>
    <div className="learn-heading"><h1>{course.title}</h1><p>Your learning path</p></div>
    <div className="learn-course">
      {course.chapters.map(chapter => <ChapterPath key={chapter.id} chapter={chapter} statuses={statuses}
        current={current} focus={currentNode} onSelect={setSelected} />)}
    </div>
    <SignCredits />
    {selected && <LevelCard level={selected} status={statuses[selected.id]} onClose={() => setSelected(null)}
      resumable={Boolean(sessions.current[selected.id])} onStart={id => open(`/level/${id}`)} />}
  </main>
}
