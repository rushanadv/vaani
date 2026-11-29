import { scoreWindow } from './levelOne.js'

self.onmessage = ({ data }) => {
  const { frames, dominant, library, signId } = data
  try {
    self.postMessage(scoreWindow(frames, dominant, library, signId))
  } catch (error) {
    self.postMessage({ error: error.message })
  }
}
