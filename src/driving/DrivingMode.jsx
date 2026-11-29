import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowLeft, RotateCcw } from 'lucide-react'
import { levels } from '../data/curriculum.js'
import { useCameraSession } from '../CameraSession.jsx'
import { CINEMATIC_EASE, PillButton } from '../components/ui.jsx'
import LevelPlayer from '../learn/LevelPlayer.jsx'
import './driving.css'

function isAllowedOrigin(origin) {
  if (!origin) return false
  if (origin === window.location.origin) return true
  return import.meta.env.DEV && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
}

export default function DrivingMode({ onBack, sessions, go }) {
  const iframeRef = useRef(null)
  const localSessions = useRef({})
  const activeSessions = sessions ?? localSessions
  const camera = useCameraSession()
  const reduced = useReducedMotion()

  const [activeLevel, setActiveLevel] = useState(null)
  const [flashVisible, setFlashVisible] = useState(false)
  const [overlayKey, setOverlayKey] = useState(0)
  const passedRef = useRef(false)
  const flashTimerRef = useRef(null)
  const iframeSrc = `${import.meta.env.BASE_URL}drive/index.html`

  const postToGame = useCallback((message) => {
    const win = iframeRef.current?.contentWindow
    if (!win) return
    win.postMessage(message, window.location.origin)
  }, [])

  const closeOverlay = useCallback((passed) => {
    if (!activeLevel) return
    const finishedId = activeLevel.id
    camera.releasePageCamera()
    camera.setDriveLevelActive?.(false)
    setActiveLevel(null)
    setFlashVisible(false)
    if (flashTimerRef.current) {
      window.clearTimeout(flashTimerRef.current)
      flashTimerRef.current = null
    }

    postToGame({
      type: 'vaani-level-done',
      levelId: finishedId,
      passed: Boolean(passed),
    })

    window.setTimeout(() => {
      iframeRef.current?.contentWindow?.focus()
    }, 60)
  }, [activeLevel, camera, postToGame])

  useEffect(() => {
    return () => {
      camera.releasePageCamera()
      camera.setDriveLevelActive?.(false)
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current)
    }
  }, [camera.releasePageCamera, camera.setDriveLevelActive])

  useEffect(() => {
    function handleMessage(event) {
      if (!isAllowedOrigin(event.origin)) return
      if (event.source !== iframeRef.current?.contentWindow) return
      const data = event.data
      if (!data || typeof data !== 'object') return

      if (data.type === 'vaani-drive-checkpoint') {
        const level = levels.find(item => item.id === data.levelId)
        if (!level) return

        postToGame({ type: 'vaani-drive-pause' })
        passedRef.current = false
        camera.setDriveLevelActive?.(true)
        setOverlayKey(k => k + 1)

        if (reduced) {
          setActiveLevel(level)
        } else {
          setFlashVisible(true)
          if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current)
          flashTimerRef.current = window.setTimeout(() => {
            setActiveLevel(level)
            flashTimerRef.current = window.setTimeout(() => {
              setFlashVisible(false)
            }, 220)
          }, 180)
        }
      } else if (data.type === 'vaani-drive-navigate') {
        const target = typeof data.path === 'string' && data.path.startsWith('/') ? data.path : '/learn'
        if (go) go(target)
        else onBack()
      }
    }

    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [camera, go, onBack, postToGame, reduced])

  useEffect(() => {
    if (!activeLevel) return
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeOverlay(passedRef.current)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeLevel, closeOverlay])

  function handleOverlayGo(target) {
    // Only navigate out if user completed or explicitly clicked Exit inside LevelPlayer
    closeOverlay(passedRef.current)
    void target
  }

  function handleResetRoadTrip() {
    if (activeLevel) {
      camera.releasePageCamera()
      camera.setDriveLevelActive?.(false)
      setActiveLevel(null)
    }
    postToGame({ type: 'vaani-drive-reset' })
    iframeRef.current?.contentWindow?.focus()
  }

  return (
    <main className="drive-shell" aria-label="Vaani Road Trip driving world">
      <iframe
        ref={iframeRef}
        className="drive-iframe"
        src={iframeSrc}
        title="Vaani Road Trip — 3D Driving Experience"
        allow="autoplay"
        onLoad={() => iframeRef.current?.contentWindow?.focus()}
      />

      {!activeLevel && (
        <>
          <div className="drive-hud-top-left">
            <PillButton className="drive-back-pill" onClick={onBack}>
              <ArrowLeft size={16} aria-hidden="true" />
              Back to Vaani
            </PillButton>
          </div>

          <div className="drive-hud-top-right">
            <PillButton className="drive-reset-pill" onClick={handleResetRoadTrip}>
              <RotateCcw size={15} aria-hidden="true" />
              Reset road trip
            </PillButton>
          </div>

          <div className="drive-credit-badge">
            Driving experience based on folio-2025 by Bruno Simon (MIT)
          </div>
        </>
      )}

      <AnimatePresence>
        {flashVisible && (
          <motion.div
            key="drive-flash"
            className="drive-light-flash"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.92 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {activeLevel && (
          <motion.div
            key={`overlay-${activeLevel.id}-${overlayKey}`}
            className="drive-level-overlay"
            role="dialog"
            aria-modal="true"
            aria-label={`${activeLevel.title} lesson`}
            initial={reduced ? false : { opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, scale: 0.99 }}
            transition={{ duration: reduced ? 0 : 0.34, ease: CINEMATIC_EASE }}
          >
            <div className="drive-level-scroll">
              <LevelPlayer
                key={`${activeLevel.id}-${overlayKey}`}
                level={activeLevel}
                sessions={activeSessions}
                go={handleOverlayGo}
                onComplete={() => {
                  passedRef.current = true
                }}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  )
}
