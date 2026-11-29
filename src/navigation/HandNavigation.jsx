import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DWELL_MS, moveCursor, pinchState, steeringHand } from './gesture.js'
import './hand-navigation.css'

const CONTROLS = 'button:not(:disabled), a[href], summary, [role="button"][tabindex]'
const MANUAL_PAUSE_MS = 650
const REARM_DISTANCE = 22
const CLICK_FEEDBACK_MS = 320
const EDGE_DELAY_MS = 420

function findTarget(x, y, path, modal) {
  const control = document.elementFromPoint(x, y)?.closest(CONTROLS)
  if (!control || (modal && !modal.contains(control)) ||
      control.closest('[aria-disabled="true"], [inert], [data-hand-nav-ignore], .progress-dev')) return null
  const screen = control.closest('[data-screen-path]')
  return !screen || screen.dataset.screenPath === path ? control : null
}

function HandCursor({ handsRef, path }) {
  const [layer] = useState(() => {
    const element = document.createElement('div')
    element.className = 'hand-cursor'
    element.setAttribute('aria-hidden', 'true')
    return element
  })
  const route = useRef(path)
  route.current = path
  const ring = useRef(null)

  useEffect(() => {
    document.body.append(layer)
    let preferred, position, hovered, activated
    let currentPath = route.current
    let hoveredAt = 0, activationPoint, clickUntil = 0, pauseUntil = 0
    let closed = null, lastStamp = null, lastFrame = performance.now()
    let edge = 0, edgeSince = 0, raf

    function setHovered(target, now) {
      if (target === hovered) return
      hovered?.removeAttribute('data-hand-hover')
      hovered = target
      hoveredAt = now
      target?.setAttribute('data-hand-hover', '')
    }

    function resetGesture() {
      closed = null
      lastStamp = null
      edge = 0
      setHovered(null, 0)
    }

    function onManualInput(event) {
      if (!event.isTrusted) return
      pauseUntil = performance.now() + MANUAL_PAUSE_MS
      resetGesture()
    }

    function draw(now) {
      raf = requestAnimationFrame(draw)
      const seconds = Math.min(.05, (now - lastFrame) / 1000)
      lastFrame = now
      const hand = document.hidden ? null : steeringHand(handsRef.current, preferred, now)
      if (!hand) {
        layer.dataset.visible = 'false'
        position = undefined
        preferred = undefined
        resetGesture()
        return
      }
      if (hand.side !== preferred || currentPath !== route.current) resetGesture()
      preferred = hand.side
      currentPath = route.current

      const { clientWidth: width, clientHeight: height } = document.documentElement
      position = moveCursor(position, hand.imageLandmarks[8], width, height, seconds)
      const { x, y } = position
      const modal = document.querySelector('dialog:modal')
      const container = modal ?? document.body
      if (layer.parentNode !== container) container.append(layer)
      layer.dataset.visible = 'true'
      layer.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%)`
      const target = now >= pauseUntil ? findTarget(x, y, currentPath, modal) : null
      if (target !== activated && activationPoint &&
          Math.hypot(x - activationPoint.x, y - activationPoint.y) >= REARM_DISTANCE) {
        activated = null
        activationPoint = undefined
      }
      setHovered(target, now)

      let pinched = false
      if (hand.lastSeenMs !== lastStamp) {
        const next = pinchState(hand.worldLandmarks, closed)
        pinched = closed === false && next
        closed = next
        lastStamp = hand.lastSeenMs
      }
      const eligible = hovered && now >= clickUntil
      const fill = eligible && !activated ? Math.min(1, (now - hoveredAt) / DWELL_MS) : 0
      if (eligible && (pinched || fill >= 1)) {
        activated = hovered
        activationPoint = position
        clickUntil = now + CLICK_FEEDBACK_MS
        hovered.focus({ preventScroll: true })
        hovered.click()
      }
      const fired = now < clickUntil
      layer.dataset.phase = fired ? 'click' : hovered ? 'hover' : 'idle'
      ring.current?.setAttribute('stroke-dashoffset', String(fired ? 0 : 1 - fill))

      // Leave the edge stationary for a moment to scroll the long Learn path.
      const direction = target || modal || activated || now < pauseUntil ? 0 : y > height - 52 ? 1 : y < 26 ? -1 : 0
      if (direction !== edge) {
        edge = direction
        edgeSince = now
      }
      if (edge && now - edgeSince >= EDGE_DELAY_MS) window.scrollBy(0, edge * 410 * seconds)
    }

    window.addEventListener('pointerdown', onManualInput, true)
    window.addEventListener('keydown', onManualInput, true)
    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      setHovered(null, 0)
      window.removeEventListener('pointerdown', onManualInput, true)
      window.removeEventListener('keydown', onManualInput, true)
      layer.remove()
    }
  }, [handsRef, layer])

  return createPortal(<svg viewBox="0 0 38 38" focusable="false">
    <circle className="hand-cursor-track" cx="19" cy="19" r="14" />
    <circle className="hand-cursor-fill" ref={ring} cx="19" cy="19" r="14" pathLength="1"
      strokeDasharray="1" strokeDashoffset="1" transform="rotate(-90 19 19)" />
    <circle className="hand-cursor-dot" cx="19" cy="19" r="4" />
  </svg>, layer)
}

export default function HandNavigation({ camera, path }) {
  const [showGuide, setShowGuide] = useState(true)
  useEffect(() => {
    if (camera.status !== 'live') return
    setShowGuide(true)
    const timer = window.setTimeout(() => setShowGuide(false), 5500)
    return () => window.clearTimeout(timer)
  }, [camera.status])

  const message = camera.status === 'live' ? 'Point with your index finger. Hold or pinch to select.' :
    camera.status === 'error' ? camera.message : 'Starting camera for hand navigation…'
  return <>
    <div className="hand-nav-guide" role="status" data-dim={!showGuide && camera.status === 'live'}>{message}</div>
    {camera.status === 'live' && <HandCursor handsRef={camera.handsRef} path={path} />}
  </>
}
