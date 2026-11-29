const clamp = value => Math.max(0, Math.min(1, value))

export const CONTACT_MS = 100
export const TOUCH_SEQUENCE_MS = 1950
export const REACH_SEEN = 'hand-mirror:reach-seen'

export function meetingPoint(elapsed, narrow, reduced) {
  const arrive = 1 - (1 - clamp(elapsed / 3)) ** 3
  return {
    x: (narrow ? .4 : .54) + (reduced ? 0 : .075 * (1 - arrive)),
    y: narrow ? .46 : .50,
  }
}

export function reachProximity(distance, width) {
  const amount = clamp(1 - distance / Math.max(145, width * .34))
  return amount * amount * (3 - 2 * amount)
}

export function attraction(distance, screenWidth) {
  return .72 * clamp(1 - distance / (screenWidth * .15)) ** 1.4
}
