export const DWELL_MS = 600
const FRESH_MS = 230
const FRAME_MARGIN = .16
const EDGE_INSET = 7
const DEAD_ZONE_PX = 6
const CURSOR_SPEED = 24
const PINCH_CLOSE = .27
const PINCH_OPEN = .43

export function steeringHand(hands, preferred, now) {
  const isFresh = hand => hand?.detected && now - hand.receivedMs <= FRESH_MS
  if (isFresh(hands[preferred])) return hands[preferred]
  return Object.values(hands).filter(isFresh).sort((a, b) => b.score - a.score)[0]
}

function screenAxis(value, pixels) {
  const normalized = (value - FRAME_MARGIN) / (1 - FRAME_MARGIN * 2)
  return Math.max(EDGE_INSET, Math.min(pixels - EDGE_INSET, normalized * pixels))
}

export function moveCursor(position, tip, width, height, seconds) {
  const x = screenAxis(1 - tip.x, width)
  const y = screenAxis(tip.y, height)
  if (!position) return { x, y }
  const dx = x - position.x, dy = y - position.y
  const distance = Math.hypot(dx, dy)
  if (distance <= DEAD_ZONE_PX) return position
  const alpha = (1 - Math.exp(-seconds * CURSOR_SPEED)) * (1 - DEAD_ZONE_PX / distance)
  return { x: position.x + dx * alpha, y: position.y + dy * alpha }
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

// Normalizing by palm width makes a pinch comparable across camera distances.
// A newly visible, already pinched hand must open before it can click.
export function pinchState(points, closed) {
  const palm = distance(points[5], points[17])
  if (palm < .008) return closed
  const ratio = distance(points[4], points[8]) / palm
  return closed === false ? ratio < PINCH_CLOSE : ratio < PINCH_OPEN
}
