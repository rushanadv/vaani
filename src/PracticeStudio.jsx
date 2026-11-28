import { useEffect, useRef, useState } from 'react'
import { CameraPanel, TrackingDebug } from './CameraPanel.jsx'
import { useHandTracking } from './useHandTracking.js'
import HandScene from './HandScene.jsx'
import { WristDiagnostics } from './WristDiagnostics.jsx'
import { GESTURE_LABELS } from './gestureFixtures.js'


const MODEL_SOURCE = 'https://sketchfab.com/3d-models/free-pack-vr-hands-rigged-b3b8309e59c748e3956531c8f57dd233'
const MODEL_LICENSE = 'https://creativecommons.org/licenses/by/4.0/'

export default function PracticeStudio({ onBack }) {
  const backRef = useRef(null)
  useEffect(() => { backRef.current.focus() }, [])
  const [modelChoice, setModelChoice] = useState('realistic')
  const [showSkeleton, setShowSkeleton] = useState(false)
  const [fingerOverlay, setFingerOverlay] = useState(false)
  const [diagnostics, setDiagnostics] = useState(null)
  const [cameraRequest, setCameraRequest] = useState(null)
  const videoRef = useRef(null)
  const fixtureOverlay = import.meta.env.DEV && Boolean(diagnostics &&
    Object.values(diagnostics).some((pose) => pose in GESTURE_LABELS))
  const showFingers = import.meta.env.DEV && (fingerOverlay || fixtureOverlay)
  const tracking = useHandTracking(videoRef, cameraRequest)

  function toggleCamera() {
    const start = !cameraRequest || tracking.status === 'error'
    setCameraRequest(start ? Symbol('camera request') : null)
  }

  function toggleDiagnostics() {
    setCameraRequest(null)
    setDiagnostics((poses) => poses ? null : { Left: 'front', Right: 'front' })
  }

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key.toLowerCase() === 's' && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey) {
        setShowSkeleton((visible) => !visible)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <main className="studio">
      <header className="studio-header">
        <div className="studio-brand">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <h1>Hand Mirror</h1>
        </div>
        <div className="studio-controls">
          <button type="button" className="skeleton-toggle" ref={backRef} onClick={onBack}>Back</button>
          <select className="model-select" aria-label="Hand model" value={modelChoice}
            onChange={(event) => setModelChoice(event.target.value)}>
            <option value="polyone">PolyOne hands</option>
            <option value="realistic">Realistic hands</option>
          </select>
          {import.meta.env.DEV && (
            <>
              <button className="skeleton-toggle" aria-pressed={Boolean(diagnostics)} onClick={toggleDiagnostics}>
                Wrist test
              </button>
              <button className="skeleton-toggle" aria-pressed={showFingers} disabled={fixtureOverlay}
                onClick={() => setFingerOverlay((shown) => !shown)}>
                Finger overlay
              </button>
            </>
          )}
          <button className="skeleton-toggle" aria-pressed={showSkeleton} aria-keyshortcuts="S"
            onClick={() => setShowSkeleton((visible) => !visible)}>
            <span>Skeleton</span><kbd>S</kbd>
          </button>
        </div>
      </header>
      <section className="stage" aria-label="Interactive 3D hand model">
        <HandScene recordRender={tracking.recordRender} modelChoice={modelChoice} showSkeleton={showSkeleton} handsRef={tracking.handsRef} cameraActive={['starting', 'loading', 'live'].includes(tracking.status)} diagnostics={diagnostics} showFingers={showFingers} />
        <div className="stage-decoration" aria-hidden="true">
          <i /><i /><i /><i />
        </div>
        <TrackingDebug {...tracking} />
        {showFingers && (
          <aside className="finger-legend" aria-label="Finger overlay legend">
            <span>Rig bones</span><span>Landmark directions</span>
          </aside>
        )}
        {import.meta.env.DEV && diagnostics ? (
          <WristDiagnostics poses={diagnostics}
            onChange={(side, pose) => setDiagnostics((current) => ({ ...current, [side]: pose }))} />
        ) : (
          <CameraPanel videoRef={videoRef} status={tracking.status} message={tracking.message} onToggle={toggleCamera} />
        )}
        <p className="orbit-hint">Drag to orbit <span aria-hidden="true">·</span> Scroll to zoom</p>
      </section>
      <footer className="credit">
        {modelChoice === 'realistic' ? (
          <>Hand models: <a href="https://sketchfab.com/3d-models/rigged-hand-eae97cc2a742413cb5338ab942b12c1e">Rigged hand</a> by Elena FF,{' '}
            <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. Supplied left asset mirrored.</>
        ) : (
          <>Hand models: <a href={MODEL_SOURCE}>"Free Pack - VR Hands (Rigged)"</a> by PolyOne Studio (Sketchfab),{' '}
            <a href={MODEL_LICENSE}>CC BY</a>.</>
        )}
      </footer>
    </main>
  )
}
