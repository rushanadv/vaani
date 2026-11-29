import { useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import { CONTACT_MS, meetingPoint, reachProximity } from './reachGeometry.js'

const THREADS = 5
const SPARKS = 13

export default function ReachEffects({ stage, start, pointer, effects, camera, cursorMode, connected, reduced, onTouch }) {
  const threads = useRef(null), dot = useRef(null), trail = useRef(null)
  const touch = useRef(onTouch)
  touch.current = onTouch

  useEffect(() => {
    const host = stage.current
    const svg = threads.current
    const paths = svg.querySelectorAll('path.reach-thread')
    const sparks = svg.querySelectorAll('circle')
    const intro = host.closest('.reach-intro')
    let width = host.clientWidth, height = host.clientHeight
    const resize = new ResizeObserver(([entry]) => {
      width = entry.contentRect.width
      height = entry.contentRect.height
    })
    resize.observe(host)
    let frame, thresholdSince = null, highlight = 0, last = performance.now()
    let smoothed = null, tail = null
    let lastX, lastY, lastProximity, lastWrist
    const follow = (a, b, amount) => a + (b - a) * amount
    function render(now) {
      frame = requestAnimationFrame(render)
      const dt = Math.min(50, now - last)
      last = now
      if (!width || !height) return
      const t = (now - start.current) / 1000
      const point = meetingPoint(t, width < 700, reduced)
      const x = width * point.x, y = height * point.y
      const wrist = effects.current.wrist
      if (wrist && (wrist.x !== lastWrist?.x || wrist.y !== lastWrist?.y)) {
        host.style.setProperty('--wrist-x', `${wrist.x}%`)
        host.style.setProperty('--wrist-y', `${wrist.y}%`)
        lastWrist = wrist
      }
      if (!connected) {
        if (x !== lastX) host.style.setProperty('--reach-x', `${x}px`)
        if (y !== lastY) host.style.setProperty('--reach-y', `${y}px`)
        lastX = x
        lastY = y
      }
      const raw = camera ? effects.current.hand : pointer.current
      if (document.hidden) {
        thresholdSince = null
        return
      }
      const dx = raw ? raw.x * width : x, dy = raw ? raw.y * height : y
      const distance = raw ? Math.hypot(dx - x, dy - y) : Infinity
      highlight = follow(highlight, connected ? 1 : reachProximity(distance, width), 1 - Math.exp(-dt * .012))
      effects.current.proximity = highlight
      const proximity = reduced ? '0' : highlight.toFixed(3)
      if (proximity !== lastProximity) intro.style.setProperty('--reach-near', proximity)
      lastProximity = proximity
      if (!connected && distance <= Math.max(24, Math.min(40, width * .027))) {
        thresholdSince ??= now
        if (now - thresholdSince >= CONTACT_MS) touch.current()
      } else thresholdSince = null

      const show = cursorMode && raw && !camera && !connected
      dot.current.style.opacity = show ? '1' : '0'
      trail.current.style.opacity = show && !reduced ? '.55' : '0'
      if (show) {
        smoothed ??= [dx, dy]
        tail ??= smoothed.slice()
        const smooth = reduced ? 1 : 1 - Math.exp(-dt * .036)
        for (const [i, target] of [dx, dy].entries()) {
          smoothed[i] = follow(smoothed[i], target, smooth)
          tail[i] = follow(tail[i], smoothed[i], 1 - Math.exp(-dt * .018))
        }
        dot.current.style.transform = `translate(${smoothed[0]}px, ${smoothed[1]}px)`
        trail.current.setAttribute('d', `M${smoothed[0]},${smoothed[1]} Q${(smoothed[0] + tail[0]) / 2},${smoothed[1]} ${tail[0]},${tail[1]}`)
      } else {
        smoothed = tail = null
      }

      const intensity = !reduced && !connected && raw && (camera || cursorMode) ? highlight : 0
      svg.style.setProperty('--thread-light', String(intensity))
      if (intensity < .025) return
      for (const [i, path] of paths.entries()) {
        const spread = (i - 2) * (10 + highlight * 13)
        const bend = spread + Math.sin(t * 5 + i * 1.5) * (4 + highlight * 9)
        path.style.opacity = i < 1 + highlight * THREADS ? String(.55 + highlight * .45) : '0'
        path.setAttribute('d', `M${dx},${dy} Q${(dx + x) / 2 + bend * .3},${(dy + y) / 2 + bend} ${x},${y}`)
      }
      for (const [i, spark] of sparks.entries()) {
        const travel = (t * (.6 + (i % 3) * .19) + i * .217) % 1
        const arc = Math.sin(travel * Math.PI) * Math.sin(i * 2.4 + t * 2) * (8 + highlight * 23)
        spark.setAttribute('cx', String(follow(dx, x, travel) + arc * .3))
        spark.setAttribute('cy', String(follow(dy, y, travel) + arc))
        spark.style.opacity = i / SPARKS < highlight ? String(Math.sin(travel * Math.PI)) : '0'
      }
    }
    frame = requestAnimationFrame(render)
    return () => {
      resize.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [camera, connected, cursorMode, effects, pointer, reduced, stage, start])

  return <>
    <svg ref={threads} className="reach-threads" aria-hidden="true">
      <defs><linearGradient id="reach-trail"><stop stopColor="#edfff2" /><stop offset="1" stopColor="#8af9d0" stopOpacity="0" /></linearGradient></defs>
      <g className="reach-thread-group">
        {Array.from({ length: THREADS }, (_, i) => <path className="reach-thread" key={i} />)}
        {Array.from({ length: SPARKS }, (_, i) => <circle key={i} r={i % 4 ? 1.6 : 2.7} />)}
      </g>
      <path className="reach-cursor-tail" ref={trail} />
    </svg>
    <i ref={dot} className="reach-cursor-dot" aria-hidden="true" />
    <button type="button" className="reach-target" aria-label="Touch the light to continue" disabled={connected}
      onClick={event => { if (event.detail === 0 || event.pointerType === 'touch') touch.current() }}>
      <span className="reach-target-label" aria-hidden="true">Reach here</span>
    </button>
    {connected && <div className="reach-contact" aria-hidden="true">
      {!reduced && <>
        <svg className="reach-filter" width="0" height="0"><defs>
          <filter id="reach-refraction"><feTurbulence type="fractalNoise" baseFrequency=".013 .022" numOctaves="2" seed="12" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="53" xChannelSelector="R" yChannelSelector="G" /></filter>
        </defs></svg>
        <div className="reach-refraction" /><div className="reach-shockwave" />
        <div className="reach-burst">{Array.from({ length: 22 }, (_, i) => <i key={i}
          style={{ '--angle': `${i * 137.508}deg`, '--distance': `${115 + (i * 37) % 210}px`, '--delay': `${i % 5 * 28}ms` }} />)}</div>
      </>}
      <motion.div layoutId={reduced ? undefined : 'reach-course-light'} className="reach-flash" />
    </div>}
  </>
}
