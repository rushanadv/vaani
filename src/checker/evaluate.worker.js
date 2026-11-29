import { bestMatch, feedbackFor } from './compare.js'
import { resample } from './features.js'

self.onmessage = ({ data }) => {
  try {
    const attempt = resample(data.frames, data.dominant)
    const match = bestMatch(attempt, data.reference.takes)
    const passed = Boolean(match && match.overall >= data.reference.threshold)
    self.postMessage({ ...match, passed, tip: passed ? null : feedbackFor(match),
      path: attempt?.map(frame => frame[0].location), threshold: data.reference.threshold })
  } catch {
    self.postMessage({ passed: false, tip: 'The checker couldn’t read this attempt. Give it another go.' })
  }
}
