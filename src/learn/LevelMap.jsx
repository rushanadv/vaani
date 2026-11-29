import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useIsPresent, useReducedMotion, useScroll } from 'framer-motion'
import { ArrowRight, Check, LockKeyhole, Star, Trophy, Wheat } from 'lucide-react'
import { CINEMATIC_EASE, GlassCard, Modal, PillButton } from '../components/ui.jsx'
import { course, levels, signs } from '../data/curriculum.js'
import { useProgress } from '../state/progress.js'
import { useMira } from '../state/mira.js'
import { SignCredits } from './SignPreview.jsx'
import { SignThumbnails } from './MapMedia.jsx'
import './map.css'

const STOP_HEIGHT = 267
const TRACK_WIDTH = 760
const PLACEMENTS = [250, 512, 324, 512, 248, 420]
const CHAPTER_NAMES = ['Say Hello', 'Family', 'Numbers', 'Feelings', 'Questions']
const ANIMATE = { duration: .68, ease: CINEMATIC_EASE }
const APPEAR = { opacity: 0, y: 24, filter: 'blur(12px)' }
const SHARP = { opacity: 1, y: 0, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }
const orbRoot = `${import.meta.env.BASE_URL}signs/orbs/`
const number = value => String(value).padStart(2, '0')
const chapterLocked = (chapter, statuses) => chapter.soon || chapter.levels.every(level => statuses[level.id].status === 'locked')
const actionName = (status, resumable) => status === 'locked' ? 'Locked' : resumable ? 'Resume' : status === 'completed' ? 'Replay' : 'Start'

function Stars({ count, arc = false }) {
  return <span className={arc ? 'atlas-stars atlas-stars--arc' : 'atlas-stars'} aria-label={`${count} out of 3 stars`}>
    {Array.from({ length: arc ? count : 3 }, (_, i) => <Star key={i} size={17} aria-hidden="true"
      data-earned={i < count} fill={i < count ? 'currentColor' : 'none'} />)}
  </span>
}

function ChapterIdentity({ chapter, index, statuses, open, sticky = false, reduced }) {
  const present = useIsPresent()
  const count = chapter.levels.filter(level => statuses[level.id].status === 'completed').length
  const unlocked = chapter.levels.find(level => statuses[level.id].status === 'available')
  const next = unlocked ?? chapter.levels.find(level => statuses[level.id].status === 'completed')
  const ids = [...new Set(chapter.levels.flatMap(level => level.signIds))]
  return <motion.div className="atlas-identity" data-world={index} inert={!present}
    initial={sticky && !reduced ? APPEAR : false} animate={SHARP}
    exit={sticky && !reduced ? { opacity: 0, y: -12, transition: { duration: .2 } } : undefined}
    transition={reduced ? { duration: 0 } : ANIMATE}>
    <span className="atlas-watermark" aria-hidden="true">{number(index + 1)}</span>
    <div className="atlas-identity-content">
      <p className="atlas-kicker"><span /> Chapter {number(index + 1)}</p>
      <h2>{chapter.title}</h2>
      <p className="atlas-chapter-description">{chapter.subtitle}</p>
      {chapter.levels.length > 0 && <>
        <p className="atlas-total"><strong>{count}</strong> of {chapter.levels.length} levels</p>
        <progress className="atlas-progress" aria-label={`${chapter.title} progress`} max={chapter.levels.length} value={count} />
        <SignThumbnails ids={ids} />
      </>}
      {next ? <PillButton variant="primary" className="atlas-continue" onClick={() => open(next)}>
        <span>{unlocked ? 'Continue: ' : 'Replay: '}{next.title}</span><ArrowRight size={20} aria-hidden="true" />
      </PillButton> : <p className="atlas-chapter-lock"><LockKeyhole size={16} aria-hidden="true" />
        {chapter.soon ? 'Coming soon' : 'Unlocks after the Say Hello checkpoint'}</p>}
    </div>
  </motion.div>
}

function Atmosphere({ active, layer, reduced }) {
  const [paused, setPaused] = useState(document.hidden)
  useEffect(() => {
    const sync = () => setPaused(document.hidden)
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])

  return <div ref={layer} className="atlas-atmosphere" aria-hidden="true" data-paused={paused || reduced} data-world={active}>
    <div className="atlas-sky atlas-sky--mint" data-active={active === 0} />
    <div className="atlas-sky atlas-sky--peach" data-active={active === 1} />
    <div className="atlas-sky atlas-sky--lilac" data-active={active > 1} />
    <i className="atlas-cloud atlas-cloud--near" /><i className="atlas-cloud atlas-cloud--mid" /><i className="atlas-cloud atlas-cloud--far" />
    <i className="atlas-rays" />
    <div className="atlas-dust">{Array.from({ length: 9 }, (_, i) => <i key={i} style={{
      '--left': `${(i * 27 + 8) % 100}%`, '--top': `${(i * 17 + 12) % 100}%`, '--delay': `-${i * 1.3}s`, '--size': `${8 + i % 4 * 4}px`,
    }} />)}</div>
    <i className="film-grain" />
  </div>
}

function useAtlasScroll(sections, atmosphere, reduced, setActive) {
  useEffect(() => {
    let frame = 0
    let previousChapter = -1
    const root = sections.current.closest('.app-root')
    const header = root.querySelector('.app-top')
    function update() {
      frame = 0
      const view = window.innerHeight
      const children = [...sections.current.children]
      const readingLine = Math.max(view * .36, header.offsetHeight + 60)
      const active = children.reduce((last, section, index) =>
        section.getBoundingClientRect().top <= readingLine ? index : last, 0)
      if (active !== previousChapter) {
        previousChapter = active
        setActive(active)
      }
      const height = Math.max(1, document.documentElement.scrollHeight - view)
      const depth = Math.min(1, Math.max(0, window.scrollY / height))
      root.style.setProperty('--map-depth', depth.toFixed(4))
      if (!reduced) atmosphere.current.style.setProperty('--atlas-drift', `${depth * -180}px`)
    }
    function queue() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', queue, { passive: true })
    window.addEventListener('resize', queue)
    const observer = new ResizeObserver(queue)
    observer.observe(sections.current)
    return () => {
      window.removeEventListener('scroll', queue)
      window.removeEventListener('resize', queue)
      observer.disconnect()
      cancelAnimationFrame(frame)
      root.style.removeProperty('--map-depth')
    }
  }, [sections, atmosphere, reduced, setActive])
}

function OrbPreview({ level, status, sessions, open, autoplay }) {
  return <GlassCard className="atlas-preview">
    <p className="atlas-kicker">{level.type === 'checkpoint' ? 'Checkpoint' : 'Signs in this level'}</p>
    <h3>{level.title}</h3>
    <SignThumbnails ids={level.signIds} autoplay={autoplay} />
    <div className="atlas-preview-actions">
      <Stars count={status.bestStars} />
      <PillButton variant="primary" disabled={status.status === 'locked'} onClick={() => open(level)}>
        {actionName(status.status, sessions.current[level.id])}
      </PillButton>
    </div>
    {status.status === 'locked' && <p className="atlas-lock-copy">Finish the previous level to unlock this one.</p>}
  </GlassCard>
}

function Orb({ level, index, current, focus, status, sessions, open, select, reduced, previewAllowed }) {
  const orb = useRef(null)
  const art = useRef(null)
  const timer = useRef(null)
  const [preview, setPreview] = useState(null)
  const isCurrent = level.id === current
  const checkpoint = level.type === 'checkpoint'

  useEffect(() => {
    const element = orb.current
    const observer = new IntersectionObserver(([entry]) => { element.dataset.onscreen = String(entry.isIntersecting) })
    observer.observe(element)
    return () => { observer.disconnect(); window.clearTimeout(timer.current) }
  }, [])

  function show(source) {
    if (!window.matchMedia('(min-width:1200px)').matches) return
    window.clearTimeout(timer.current)
    setPreview(source)
  }

  function hide(delay = 0) {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setPreview(null), delay)
  }

  return <motion.div className="atlas-stop" style={{ '--spot': `${PLACEMENTS[index] / TRACK_WIDTH * 100}%` }}
    data-side={PLACEMENTS[index] > TRACK_WIDTH / 2 ? 'right' : 'left'} data-preview={Boolean(preview && previewAllowed)}
    initial={reduced ? false : APPEAR} whileInView={SHARP} viewport={{ once: true, amount: .1 }}
    transition={reduced ? { duration: 0 } : { ...ANIMATE, delay: index % 3 * .075 }}>
    <div className="atlas-orb-group" data-current={isCurrent} data-checkpoint={checkpoint}
      onPointerEnter={event => { if (event.pointerType === 'mouse') show('pointer') }}
      onPointerLeave={() => hide(150)}
      onFocus={() => show('focus')}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) hide(100) }}
      onKeyDown={event => { if (event.key === 'Escape') hide() }}>
      {isCurrent && <PillButton className="atlas-start" aria-label={`Start ${level.title}`} onClick={() => open(level)}>
        Start <ArrowRight size={15} aria-hidden="true" />
      </PillButton>}
      <motion.button layoutId={`level-disc-${level.id}`} className="atlas-orb-button" id={`node-${level.id}`}
        ref={node => { orb.current = node; if (isCurrent) focus.current = node }}
        data-status={status.status} aria-current={isCurrent ? 'step' : undefined}
        aria-label={`${level.title}, ${status.status}`} onClick={() => { hide(); select(level) }}
        onPointerMove={event => {
          if (reduced || event.pointerType !== 'mouse') return
          const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
          art.current.style.setProperty('--tilt-y', `${((event.clientX - left) / width - .5) * 20}deg`)
          art.current.style.setProperty('--tilt-x', `${(.5 - (event.clientY - top) / height) * 20}deg`)
        }}
        onPointerLeave={() => {
          art.current.style.removeProperty('--tilt-x')
          art.current.style.removeProperty('--tilt-y')
        }}>
        <span className="atlas-orb-glass" ref={art}>
          {checkpoint ? <span className="atlas-trophy"><Wheat /><Trophy /><Wheat /></span> :
            <img src={orbRoot + level.signIds[0] + '.png'} alt="" loading={index === 0 && isCurrent ? 'eager' : 'lazy'} decoding="async" />}
        </span>
        {status.status === 'locked' && <span className="atlas-orb-badge"><LockKeyhole size={15} aria-hidden="true" /></span>}
        {status.status === 'completed' && <span className="atlas-orb-badge"><Check size={16} aria-hidden="true" /></span>}
        {status.status === 'completed' && <Stars count={status.bestStars} arc />}
      </motion.button>
      <div className="atlas-orb-caption"><span>Level {number(index + 1)}</span><strong>{level.title}</strong></div>
      {preview && previewAllowed && <OrbPreview {...{ level, status, sessions, open }} autoplay={preview === 'pointer' && !reduced} />}
    </div>
  </motion.div>
}

function segment(fromX, fromY, toX, toY) {
  const bend = (toY - fromY) * .62
  return `M ${fromX} ${fromY} C ${fromX} ${fromY + bend} ${toX} ${toY - bend} ${toX} ${toY}`
}

function Ribbon({ chapter, statuses, track, current, reduced }) {
  const sequence = chapter.levels
  const paths = sequence.map((level, i) => {
    const y = (i + .5) * STOP_HEIGHT
    return {
      id: level.id,
      completed: statuses[level.id].status === 'completed' || (i > 0 && statuses[sequence[i - 1].id].status === 'completed'),
      path: segment(i ? PLACEMENTS[i - 1] : TRACK_WIDTH * .79, i ? y - STOP_HEIGHT : 0, PLACEMENTS[i], y),
    }
  })
  const trackHeight = sequence.length * STOP_HEIGHT
  paths.push({ id: 'tail', path: segment(PLACEMENTS[sequence.length - 1], trackHeight - STOP_HEIGHT / 2, TRACK_WIDTH * .60, trackHeight) })
  const route = paths.map(item => item.path).join(' ')
  const { scrollYProgress } = useScroll({ target: track, offset: ['start end', 'end 70%'] })
  const currentIndex = sequence.findIndex(level => level.id === current)
  const from = currentIndex > 0 ? sequence.findLastIndex((level, index) => index < currentIndex && statuses[level.id].status === 'completed') : -1
  const [active, setActive] = useState(false)

  useEffect(() => {
    if (reduced || currentIndex < 0) return
    let inView = false
    const refresh = () => setActive(inView && !document.hidden)
    const node = document.getElementById('node-' + current)
    const observer = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; refresh() },
      { rootMargin: '180px 0px' })
    if (node) observer.observe(node)
    document.addEventListener('visibilitychange', refresh)
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', refresh) }
  }, [current, currentIndex, reduced])

  const gradient = `ribbon-${chapter.id}`
  return <svg className="atlas-ribbon" viewBox={`0 0 ${TRACK_WIDTH} ${trackHeight}`} preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id={gradient} x1="0" y1="0" x2="100%" y2="0">
        <stop offset="0" stopColor="#6fc8aa" stopOpacity=".22" />
        <stop offset=".5" stopColor="#f0fff5" />
        <stop offset="1" stopColor="#82cdb3" stopOpacity=".45" />
      </linearGradient>
    </defs>
    {paths.map(({ id, path, completed }) => <g key={id} data-done={Boolean(completed)}>
      <path className="atlas-ribbon-glow" d={path} />
      <path className="atlas-ribbon-track" d={path} />
    </g>)}
    {!reduced && <motion.path className="atlas-ribbon-reveal" stroke={`url(#${gradient})`} pathLength={scrollYProgress} d={route} />}
    {!reduced && active && currentIndex >= 0 && <circle className="atlas-ribbon-light" r="5">
      <animateMotion dur="8s" repeatCount="indefinite" path={paths.slice(Math.max(0, from + 1), currentIndex + 1).map(item => item.path).join(' ')} />
    </circle>}
  </svg>
}

function ChapterStage({ chapter, index, statuses, current, focus, sessions, open, select, reduced, previewAllowed }) {
  const track = useRef(null)
  return <section id={chapter.id} className="atlas-chapter" data-locked={chapterLocked(chapter, statuses)}
    aria-label={chapter.title}>
    <div className="atlas-section-rule"><span>Chapter {number(index + 1)}</span><i /></div>
    <div className="atlas-mobile"><ChapterIdentity {...{ chapter, index, statuses, open, reduced }} /></div>
    {chapter.soon ? <motion.div className="atlas-locked-field"
      initial={reduced ? false : APPEAR} whileInView={SHARP} viewport={{ once: true, amount: .15 }}
      transition={reduced ? { duration: 0 } : ANIMATE}>
      <div className="atlas-lock-glyph"><LockKeyhole size={29} strokeWidth={1.5} aria-hidden="true" /></div>
      <p>Coming soon</p>
    </motion.div> : <div ref={track} className="atlas-track" style={{ '--stop-height': `${STOP_HEIGHT}px` }}>
      <Ribbon {...{ chapter, statuses, track, current, reduced }} />
      {chapter.levels.map((level, i) => <Orb key={level.id} index={i} status={statuses[level.id]}
        {...{ level, current, focus, sessions, open, select, reduced, previewAllowed }} />)}
    </div>}
  </section>
}

export default function LevelMap({ go, scrollPosition, saveScroll, sessions, reachArrival }) {
  const statuses = useProgress(state => state.levels)
  const current = levels.find(level => statuses[level.id].status === 'available')?.id
  const [selected, setSelected] = useState(null)
  const [active, setActive] = useState(0)
  const currentNode = useRef(null)
  const sections = useRef(null)
  const atmosphere = useRef(null)
  const reduced = useReducedMotion()
  const chapter = course.chapters[active]
  useAtlasScroll(sections, atmosphere, reduced, setActive)

  useLayoutEffect(() => {
    const hash = window.location.hash.slice(1)
    const addressed = course.chapters.some(chapter => chapter.id === hash) && document.getElementById(hash)
    if (addressed) addressed.scrollIntoView({ block: 'start' })
    else if (Number.isFinite(scrollPosition)) window.scrollTo(0, scrollPosition)
    else if (currentNode.current?.getBoundingClientRect().bottom > window.innerHeight * .86) {
      currentNode.current.scrollIntoView({ block: 'center' })
    }
  }, [scrollPosition])

  function open(level) {
    if (statuses[level.id].status === 'locked') return
    saveScroll(window.scrollY)
    go(`/level/${level.id}`)
  }

  return <main className="learn-page course-atlas" data-active-chapter={chapter.id} data-motion={reduced ? 'reduced' : 'full'}>
    <Atmosphere active={active} layer={atmosphere} reduced={reduced} />
    <header className="atlas-header">
      <motion.h1 layoutId={reachArrival && !reduced ? 'reach-course-light' : undefined}
        initial={reachArrival ? { opacity: 0, filter: reduced ? 'none' : 'blur(14px)' } : false}
        animate={{ opacity: 1, filter: 'blur(0px)', transitionEnd: { filter: 'none' } }}
        transition={{ ...ANIMATE, duration: reduced ? .3 : .78 }}>{course.title}</motion.h1>
      <nav aria-label="Course chapters" className="atlas-index">
        {course.chapters.map((entry, index) => <a key={entry.id} href={'#' + entry.id}
          aria-current={index === active ? 'location' : undefined} data-locked={chapterLocked(entry, statuses)}
          onClick={event => {
            if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return
            event.preventDefault()
            if (chapterLocked(entry, statuses)) {
              useMira.getState().show('think', '/learn', entry.soon ? 'This chapter is coming soon.' : undefined)
            }
            document.getElementById(entry.id).scrollIntoView({ block: 'start', behavior: reduced ? 'instant' : 'smooth' })
          }}>
          <span>{number(index + 1)}</span>{CHAPTER_NAMES[index]}{chapterLocked(entry, statuses) && <LockKeyhole size={12} aria-label="Locked" />}
          {index === active && <motion.i layoutId="atlas-index-line" aria-hidden="true" transition={reduced ? { duration: 0 } : ANIMATE} />}
        </a>)}
      </nav>
    </header>
    <div className="atlas-layout">
      <aside className="atlas-sidebar" aria-label="Current chapter">
        <div className="atlas-sticky">
          <AnimatePresence mode="popLayout">
            <motion.div key={chapter.id} className="atlas-identity-wrap">
              <ChapterIdentity index={active} sticky {...{ chapter, statuses, open, reduced }} />
            </motion.div>
          </AnimatePresence>
        </div>
      </aside>
      <div className="atlas-stages" ref={sections}>
        {course.chapters.map((chapter, index) => <ChapterStage key={chapter.id} focus={currentNode}
          select={setSelected} previewAllowed={!selected} {...{ chapter, index, statuses, current, sessions, open, reduced }} />)}
      </div>
    </div>
    <SignCredits />
    {selected && <Modal title={selected.title} onClose={() => setSelected(null)}>
      <p className="mono-label">{selected.type}</p>
      <h2>{selected.title}</h2>
      <p>{selected.signIds.map(id => signs[id].name).join(', ')}</p>
      <Stars count={statuses[selected.id].bestStars} />
      {statuses[selected.id].status === 'locked' && <p>Finish the previous level to unlock this one.</p>}
      <PillButton variant="primary" className="card-start" disabled={statuses[selected.id].status === 'locked'} onClick={() => open(selected)}>
        {actionName(statuses[selected.id].status, sessions.current[selected.id])}
      </PillButton>
    </Modal>}
  </main>
}
