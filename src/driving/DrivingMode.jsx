// Driving actions adapted from folio-2025 Inputs/Keyboard.js and Player.js (MIT).
import { Component, useEffect, useRef, useState } from 'react'
import DriveScene from './DriveScene.jsx'
import RAPIER from '@dimforge/rapier3d-compat'
import { createVehicle } from './vehicle.js'
import './driving.css'

const KEYS = {
  KeyW: 'gas', ArrowUp: 'gas', KeyS: 'reverse', ArrowDown: 'reverse',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyB: 'brake', ControlLeft: 'brake', ShiftLeft: 'boost', ShiftRight: 'boost',
}

function useDrivingInput() {
  const input = useRef(null)
  if (!input.current) {
    const held = new Map()
    input.current = {
      held, recover: false,
      read() {
        const actions = new Set(held.values())
        return {
          throttle: Number(actions.has('gas')) - Number(actions.has('reverse')),
          steering: Number(actions.has('left')) - Number(actions.has('right')),
          brake: actions.has('brake'), boost: actions.has('boost'),
        }
      },
    }
  }
  useEffect(() => {
    const state = input.current
    function keyDown(event) {
      if (event.metaKey || event.altKey || event.target.closest?.('input, textarea, [contenteditable]')) return
      if (!KEYS[event.code] && event.code !== 'KeyR') return
      event.preventDefault()
      if (event.code === 'KeyR') {
        if (!event.repeat) state.recover = true
      } else state.held.set(event.code, KEYS[event.code])
    }
    const keyUp = event => state.held.delete(event.code)
    const clear = () => state.held.clear()
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    window.addEventListener('blur', clear)
    document.addEventListener('visibilitychange', clear)
    return () => {
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', keyUp)
      window.removeEventListener('blur', clear)
      document.removeEventListener('visibilitychange', clear)
    }
  }, [])
  return input
}

function TouchButton({ action, input, children }) {
  const release = event => {
    input.current.held.delete(event.pointerId)
    delete event.currentTarget.dataset.held
  }
  return <button type="button" tabIndex={-1} aria-label={action}
    onPointerDown={event => {
      if (event.button !== 0) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      event.currentTarget.dataset.held = 'true'
      input.current.held.set(event.pointerId, action)
    }}
    onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}>
    {children}
  </button>
}

class DriveBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() { return { failed: true } }

  render() {
    return this.state.failed
      ? <p className="drive-fallback">3D could not start. Go back to Learn to open the lessons.</p>
      : this.props.children
  }
}

let rapierReady
let showedHint = false

export default function DrivingMode({ onBack }) {
  const [car, setCar] = useState(null)
  const [failed, setFailed] = useState(false)
  const input = useDrivingInput()
  const [showHint, setShowHint] = useState(!showedHint)
  useEffect(() => {
    if (!showHint) return
    const dismiss = () => { showedHint = true; setShowHint(false) }
    const timer = window.setTimeout(dismiss, 6500)
    window.addEventListener('keydown', dismiss, { once: true })
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', dismiss)
    }
  }, [showHint])
  useEffect(() => {
    let disposed = false
    let vehicle
    rapierReady ??= RAPIER.init()
    rapierReady.then(() => {
      if (disposed) return
      vehicle = createVehicle(RAPIER)
      setCar(vehicle)
    }).catch(() => { if (!disposed) setFailed(true) })
    return () => {
      disposed = true
      if (vehicle) {
        vehicle.world.removeVehicleController(vehicle.controller)
        vehicle.world.free()
      }
    }
  }, [])
  return <main className="drive">
    <section className="drive-stage" aria-label="Coastal driving world">
      {car && <DriveBoundary>
        <DriveScene car={car} input={input} />
      </DriveBoundary>}
      {failed && <p className="drive-fallback">Driving could not start. Go back to Learn to open the lessons.</p>}
      <nav className="drive-nav" aria-label="Learn navigation">
        <button type="button" onClick={onBack}>Back to Learn</button>
        <button type="button" onClick={() => { input.current.recover = true }}>Recover <span className="drive-key">R</span></button>
      </nav>
      {showHint && <p className="drive-hint"><span className="drive-key">WASD / arrows · B to brake · R to recover</span><span className="drive-touch-hint">Hold Drive and steer · Brake to stop</span></p>}
      <div className="drive-touch" aria-label="Touch driving controls">
        <div className="drive-steering">
          <TouchButton action="left" input={input}>←</TouchButton>
          <TouchButton action="right" input={input}>→</TouchButton>
        </div>
        <div className="drive-pedals">
          <TouchButton action="reverse" input={input}>Reverse</TouchButton>
          <TouchButton action="brake" input={input}>Brake</TouchButton>
          <TouchButton action="gas" input={input}>Drive</TouchButton>
        </div>
      </div>
    </section>
  </main>
}
