import { lazy, Suspense, useEffect, useRef, useState } from 'react'

const SignReplay = lazy(() => import('./SignReplay.jsx'))

export function SignCredits() {
  return <footer className="sign-credits">
    Sign videos: INCLUDE dataset (AI4Bharat, IIT Madras), CC BY 4.0. Hand models: PolyOne Studio (Sketchfab), CC BY.
    {' '}<a href={`${import.meta.env.BASE_URL}signs/raw/SOURCES.md`}>Video sources</a>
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

export function SyncedReplay({ videoRef, data }) {
  return <Suspense fallback={<p className="sign-replay-status">Loading 3D replay…</p>}>
    <SignReplay videoRef={videoRef} data={data} />
  </Suspense>
}

export default function SignPreview({ sign, showName }) {
  const video = useRef(null)
  const recording = useSignData(sign.dataUrl)
  if (!sign.videoUrl) return <div className="sign-preview">
    {showName && <strong>{sign.name}</strong>}
    <small>Sign video unavailable</small>
  </div>

  return <div className="sign-demonstration">
    {showName && <strong className="sign-name">{sign.name}</strong>}
    <div className="sign-panes" aria-label="Sign video and synced 3D hand replay">
      <figure>
        <video ref={video} className="sign-preview" src={sign.videoUrl} poster={sign.posterUrl}
          aria-label={showName ? `${sign.name} demonstration` : 'Sign demonstration'} controls autoPlay loop muted playsInline />
        <figcaption>Sign video</figcaption>
      </figure>
      <figure>
        {recording?.data ? <SyncedReplay videoRef={video} data={recording.data} />
          : <p className="sign-replay-status">{recording?.error ? '3D replay unavailable' : 'Loading 3D replay…'}</p>}
        <figcaption>Synced 3D hands</figcaption>
      </figure>
    </div>
  </div>
}
