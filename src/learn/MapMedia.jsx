import { useEffect, useRef, useState } from 'react'
import { signs } from '../data/curriculum.js'

function SignThumb({ id, autoplay }) {
  const sign = signs[id]
  const video = useRef(null)
  const button = useRef(null)
  const [visible, setVisible] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [pinned, setPinned] = useState(false)
  const playing = visible && (hovered || pinned || autoplay)

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(button.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const clip = video.current
    const sync = () => {
      if (playing && !document.hidden) {
        if (!clip.getAttribute('src')) clip.src = sign.videoUrl
        clip.play().catch(() => {})
      } else clip.pause()
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      document.removeEventListener('visibilitychange', sync)
      clip.pause()
    }
  }, [playing, sign.videoUrl])

  return <button type="button" ref={button} title={sign.name} aria-label={`Preview ${sign.name}`}
    aria-pressed={pinned} onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(true) }}
    onPointerLeave={() => setHovered(false)} onClick={() => setPinned(value => !value)}>
    <video ref={video} poster={visible ? sign.posterUrl : undefined} preload="none" loop muted playsInline aria-hidden="true" />
    <span>{sign.name}</span>
  </button>
}

export function SignThumbnails({ ids, autoplay = false }) {
  return <div className="atlas-thumbs" aria-label="Sign previews">
    {ids.map((id, index) => <SignThumb key={id} id={id} autoplay={autoplay && index === 0} />)}
  </div>
}
