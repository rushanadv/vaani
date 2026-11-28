import { useRef, useState } from 'react'
import { signs } from '../data/curriculum.js'
import { SignCredits, SyncedReplay, useSignData } from './SignPreview.jsx'

const DRAFT_KEY = 'hand-mirror:sign-keyframes:'

function readDraft(id, original) {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY + id)) ?? original
  } catch {
    return original
  }
}

function EditorRecording({ id, data }) {
  const sign = signs[id]
  const video = useRef(null)
  const [time, setTime] = useState(0)
  const [keyframes, setKeyframes] = useState(() => readDraft(id, data.keyframes))
  const [saved, setSaved] = useState(true)

  function seek(newTime) {
    video.current.pause()
    video.current.currentTime = Math.max(0, Math.min(newTime, data.frames.at(-1).t))
    setTime(video.current.currentTime)
  }

  function update(next) {
    setKeyframes(next)
    try {
      localStorage.setItem(DRAFT_KEY + id, JSON.stringify(next))
      setSaved(true)
    } catch {
      setSaved(false)
    }
  }

  function addKeyframe() {
    video.current.pause()
    const frame = data.frames[Math.min(data.frames.length - 1, Math.round(video.current.currentTime * data.fps))]
    if (keyframes.some(item => item.t === frame.t)) return
    seek(frame.t)
    update([...keyframes, { t: frame.t }].sort((a, b) => a.t - b.t))
  }

  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ ...data, keyframes }, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${id}.json`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <>
    <div className="sign-panes">
      <figure>
        <video className="sign-preview" ref={video} controls muted playsInline poster={sign.posterUrl} src={sign.videoUrl}
          aria-label={`${sign.name} video`} onTimeUpdate={event => setTime(event.currentTarget.currentTime)} />
        <figcaption>Sign video</figcaption>
      </figure>
      <figure><SyncedReplay videoRef={video} data={data} /><figcaption>Synced 3D hands</figcaption></figure>
    </div>
    <label className="editor-timeline">Timeline <output>{time.toFixed(3)} s</output>
      <input type="range" min="0" max={data.frames.at(-1).t} step={1 / data.fps} value={time}
        onChange={event => seek(Number(event.target.value))} />
    </label>
    <div className="editor-actions">
      <button className="learn-secondary" onClick={() => seek(time - 1 / data.fps)}>Previous frame</button>
      <button className="learn-secondary" onClick={() => seek(time + 1 / data.fps)}>Next frame</button>
      <button className="learn-primary" onClick={addKeyframe}>Mark keyframe</button>
      <button className="learn-secondary" onClick={download}>Download JSON</button>
    </div>
    <p className="editor-status" role="status">{keyframes.length} {keyframes.length === 1 ? 'keyframe' : 'keyframes'}. {saved ? 'Edits are saved in this browser.' : 'Download JSON to keep your edits.'}</p>
    <ol className="editor-keyframes">
      {keyframes.map(item => <li key={item.t}>
        <button className="learn-secondary" onClick={() => seek(item.t)}>{item.t.toFixed(3)} s</button>
        <button className="learn-secondary" onClick={() => update(keyframes.filter(frame => frame !== item))}
          aria-label={`Remove keyframe at ${item.t.toFixed(3)} seconds`}>Remove</button>
      </li>)}
    </ol>
  </>
}

export default function SignEditor({ onBack }) {
  const [id, setId] = useState('hello')
  const recording = useSignData(signs[id].dataUrl)
  return <main className="level-page">
    <div className="editor-panel">
      <button className="learn-secondary" onClick={onBack}>← Learn</button>
      <h1>Sign editor</h1>
      <div className="editor-picker"><label htmlFor="editor-sign">Sign</label>
        <select id="editor-sign" value={id} onChange={event => setId(event.target.value)}>
          {Object.entries(signs).map(([key, sign]) => <option key={key} value={key}>{sign.name}</option>)}
        </select>
      </div>
      {recording?.data ? <EditorRecording key={id} id={id} data={recording.data} />
        : <p role="status">{recording?.error ? 'Could not load this recording.' : 'Loading recording…'}</p>}
    </div>
    <SignCredits />
  </main>
}
