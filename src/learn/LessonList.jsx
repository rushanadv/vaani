import { LESSONS } from './progress.js'
import './lessons.css'

export default function LessonList({ completed, onLearn, onPractice, onLesson, selection }) {
  return <main className="lesson-list">
    <header>
      <button type="button" onClick={onLearn}>← Learn world</button>
      <button type="button" onClick={onPractice}>Free Practice</button>
    </header>
    <div className="lesson-list-heading">
      <span>Chapter 01</span>
      <h1>Hand Control</h1>
      <p>{completed.length === LESSONS.length ? 'Chapter complete' : `${completed.length} of 5 lessons complete`}</p>
    </div>
    <ol>
      {LESSONS.map((lesson, index) => {
        const done = index < completed.length
        const locked = index > completed.length
        const action = done ? 'Replay' : locked ? 'Locked' : index === 0 ? 'Start' : 'Continue'
        return <li key={lesson.id}>
          <span className="lesson-number" aria-hidden="true">{done ? '✓' : String(index + 1).padStart(2, '0')}</span>
          <div>
            <strong>{lesson.title}</strong>
            {locked && <small>Pass {LESSONS[index - 1].title} to unlock.</small>}
          </div>
          <button type="button" disabled={locked} autoFocus={selection === index}
            aria-label={`${action} ${lesson.title}`} onClick={() => onLesson(index)}>{action}</button>
        </li>
      })}
    </ol>
    <section aria-label="Upcoming chapters" className="lesson-chapters">
      {[2, 3, 4, 5].map(chapter => <div key={chapter}><span>Chapter 0{chapter}</span><strong>Coming soon</strong></div>)}
    </section>
  </main>
}
