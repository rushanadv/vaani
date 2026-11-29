import { lazy, Suspense, useEffect, useRef, useState } from 'react'

const loadReplay = () => import('./SignReplay.jsx')
const SignReplay = lazy(loadReplay)
const replays = new Map()
const replayBase = `${import.meta.env.BASE_URL}signs/replays/`

function replayFor(id) {
  if (!replays.has(id)) {
    const request = fetch(replayBase + encodeURIComponent(id) + '.json').then(response => {
      if (!response.ok) throw new Error('Replay unavailable')
      return response.json()
    }).catch(error => { replays.delete(id); throw error })
    replays.set(id, request)
  }
  return replays.get(id)
}

export function preloadReplays(ids) {
  for (const id of new Set(ids)) replayFor(id).catch(() => {})
  loadReplay().then(module => module.preloadReplayModel()).catch(() => {})
}

export function SignCredits() {
  return <footer className="sign-credits">
    Sign videos: INCLUDE dataset (AI4Bharat, IIT Madras), CC BY 4.0. Hand models: PolyOne Studio (Sketchfab), CC BY.
    {' '}<a href={`${import.meta.env.BASE_URL}signs/raw/SOURCES.md`}>Video sources</a>
    {' · '}Driving experience based on folio-2025 by Bruno Simon (MIT).
    {' '}<a href={`${import.meta.env.BASE_URL}folio-2025-license.txt`}>License</a>
  </footer>
}

export function useSignData(url) {
  const [state, setState] = useState(null)
  useEffect(() => {
    if (!url) return
    const abort = new AbortController()
    fetch(url, { signal: abort.signal })
      .then(response => {
        if (!response.ok) throw new Error('Unable to load sign recording')
        return response.json()
      })
      .then(data => {
        if (!Array.isArray(data.frames) || !data.frames.length) throw new Error('Empty sign recording')
        if (!abort.signal.aborted) setState({ url, data })
      })
      .catch(() => {
        if (!abort.signal.aborted) setState({ url, error: true })
      })
    return () => abort.abort()
  }, [url])
  return state?.url === url ? state : null
}

export function SyncedReplay({ videoRef, data, id = data?.id, hidden }) {
  const [state, setState] = useState(null)
  useEffect(() => {
    if (!id) return
    let current = true
    replayFor(id).then(recording => {
      if (current) setState({ id, recording })
    }).catch(() => { if (current) setState({ id, error: true }) })
    return () => { current = false }
  }, [id])
  return <>
    <Suspense fallback={<div className="sign-replay" aria-hidden="true" />}>
      <SignReplay videoRef={videoRef} recording={state?.id === id ? state.recording : null} hidden={hidden} />
    </Suspense>
    {state?.id === id && state?.error && <p className="sign-replay-status">3D replay unavailable.</p>}
  </>
}

export default function SignPreview({ sign, showName, hidden = false, speed = 1, compact = false }) {
  const video = useRef(null)
  const id = sign?.id
  useEffect(() => {
    const element = video.current
    if (!element) return
    element.playbackRate = speed
    if (speed < 1 && element.readyState) element.currentTime = 0
    if (hidden) element.pause()
    else element.play().catch(() => {})
  }, [hidden, id, speed])
  return <div className="sign-demonstration" hidden={hidden} data-compact={compact}>
    {showName && sign && <strong className="sign-name">{sign.name}</strong>}
    <div className="sign-panes" aria-label="Sign video and synced 3D hand replay">
      <figure>
        <video ref={video} className="sign-preview" src={sign?.videoUrl} poster={sign?.posterUrl}
          aria-label={showName ? `${sign?.name} demonstration` : 'Sign demonstration'} controls={!compact} loop muted playsInline />
        <figcaption>Sign video</figcaption>
      </figure>
      <figure>
        <SyncedReplay id={id} hidden={hidden || compact} videoRef={video} />
        <figcaption>Synced 3D hands</figcaption>
      </figure>
    </div>
  </div>
}
