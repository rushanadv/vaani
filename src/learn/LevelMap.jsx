import { useLayoutEffect, useRef, useState } from 'react'
import { motion, useReducedMotion, useScroll } from 'framer-motion'
import { ArrowUpRight, CircleHelp, Hand, Hash, Heart, LockKeyhole, RotateCcw, Star, Trophy, UsersRound, Zap } from 'lucide-react'
import { GlassCard, Modal, PillButton, SectionTitle } from '../components/ui.jsx'
import { course, levels, signs } from '../data/curriculum.js'
import { SignCredits } from './SignPreview.jsx'
import { useProgress } from '../state/progress.js'

const icons = { wave: Hand, people: UsersRound, numbers: Hash, heart: Heart, question: CircleHelp }
const activityIcons = { review: RotateCcw, speed: Zap, checkpoint: Trophy }

function Stars({ count }) {
  return <span className="learn-stars" aria-label={`${count} out of 3 stars`}>
    {[1, 2, 3].map(i => <Star key={i} aria-hidden="true" data-earned={i <= count} fill={i <= count ? 'currentColor' : 'none'} />)}
  </span>
}

function DiscIcon({ level, locked, chapter }) {
  const Icon = locked ? LockKeyhole : activityIcons[level.type] ?? icons[chapter.icon]
  return <Icon aria-hidden="true" strokeWidth={1.65} />
}

function ChapterPath({ chapter, statuses, onSelect, current, focus, index, locked }) {
  const track = useRef(null)
  const reduced = useReducedMotion()
  const { scrollYProgress } = useScroll({ target: track, offset: ['start end', 'end 65%'] })
  const sequence = chapter.levels
  const ChapterIcon = icons[chapter.icon]
  const center = index => index % 2 ? 269 : 151
  return <section className="learn-chapter" style={{ '--accent': chapter.accent }} aria-labelledby={chapter.id}>
    <GlassCard className="chapter-banner" data-locked={locked}>
      <span className="chapter-icon"><ChapterIcon aria-hidden="true" strokeWidth={1.45}/></span>
      <div><p className="mono-label">Chapter {String(index + 1).padStart(2, '0')}</p>
        <h2 id={chapter.id}>{chapter.title}</h2>
        <p className="chapter-subtitle">{locked && !chapter.soon ? 'Complete the Say Hello checkpoint to unlock Family.' : chapter.subtitle}</p>
      </div>
      {locked && <span className="chapter-lock"><LockKeyhole size={14}/>Coming soon</span>}
    </GlassCard>
    {sequence.length > 0 &&
    <div className="chapter-track" ref={track}>
      <svg className="level-trail" viewBox={`0 0 420 ${sequence.length * 128}`} preserveAspectRatio="none" aria-hidden="true">
        {sequence.slice(1).map(({ id }, index) => {
          const top = index * 128 + 64, bottom = top + 128
          const path = `M ${center(index)} ${top} C ${center(index)} ${top + 65} ${center(index + 1)} ${bottom - 65} ${center(index + 1)} ${bottom}`
          return <path key={id} d={path} className={statuses[sequence[index].id].status === 'completed' ? 'trail-completed' : 'trail-upcoming'} />
        })}
        {!reduced && <motion.path className="trail-highlight" pathLength={scrollYProgress} d={sequence.map((_, i) => {
          const x = center(i), y = i * 128 + 64
          return i ? `C ${center(i - 1)} ${y - 59} ${x} ${y - 65} ${x} ${y}` : `M ${x} ${y}`
        }).join(' ')} />}
      </svg>
      {sequence.map((level, index) => {
        const status = statuses[level.id]
        return <div className="level-stop" key={level.id} style={{ '--spot': `${center(index) / 420 * 100}%` }}>
          <motion.button layoutId={`level-disc-${level.id}`} className="level-disc" id={`node-${level.id}`} ref={level.id === current ? focus : undefined}
            data-status={status.status} data-type={level.type} aria-current={level.id === current ? 'step' : undefined}
            aria-label={`${level.title}, ${status.status}`} onClick={() => onSelect(level)}>
            <span className="level-disc-glyph"><DiscIcon level={level} locked={status.status === 'locked'} chapter={chapter} /></span>
            {status.status === 'completed' && <Stars count={status.bestStars} />}
          </motion.button>
          <span className="level-caption">{level.title}</span>
        </div>
      })}
    </div>}
  </section>
}

function LevelCard({ level, status, onClose, onStart, resumable }) {
  return <Modal title={level.title} onClose={onClose}>
    <p className="mono-label">{level.type}</p>
    <h2>{level.title}</h2>
    <p>{level.signIds.map(id => signs[id].name).join(', ')}</p>
    <Stars count={status.bestStars} />
    {status.status === 'locked' && <p>Finish the previous level to unlock this one.</p>}
    <PillButton variant="primary" className="card-start" disabled={status.status === 'locked'} onClick={() => onStart(level.id)}>
      {status.status === 'locked' ? 'Locked' : resumable ? 'Resume' : status.status === 'completed' ? 'Replay' : 'Start'}
    </PillButton>
  </Modal>
}

export default function LevelMap({ go, scrollPosition, saveScroll, sessions }) {
  const statuses = useProgress(state => state.levels)
  const current = levels.find(level => statuses[level.id].status === 'available')?.id ?? levels.at(-1).id
  const [selected, setSelected] = useState(null)
  const currentNode = useRef(null)
  useLayoutEffect(() => {
    if (Number.isFinite(scrollPosition)) window.scrollTo(0, scrollPosition)
    else if (current !== levels[0].id) currentNode.current?.scrollIntoView({ block: 'center' })
  }, [scrollPosition])
  function open(url) {
    saveScroll(window.scrollY)
    go(url)
  }
  return <main className="learn-page">
    <div className="learn-heading">
      <SectionTitle title={course.title} />
      <nav aria-label="Course chapters" className="chapter-index">
        {course.chapters.map(chapter => <a href={`#${chapter.id}`} key={chapter.id}>{chapter.title}<ArrowUpRight size={13}/></a>)}
      </nav>
    </div>
    <div className="learn-course">
      {course.chapters.map((chapter, index) => <ChapterPath key={chapter.id} chapter={chapter} statuses={statuses}
        index={index} locked={chapter.soon || chapter.levels.every(level => statuses[level.id].status === 'locked')}
        current={current} focus={currentNode} onSelect={setSelected} />)}
    </div>
    <SignCredits />
    {selected && <LevelCard level={selected} status={statuses[selected.id]} onClose={() => setSelected(null)}
      resumable={Boolean(sessions.current[selected.id])} onStart={id => open(`/level/${id}`)} />}
  </main>
}
