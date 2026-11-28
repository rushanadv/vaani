export const REPLAY_MAGIC = 0x33524d48 // HMR3 in a little-endian file.
export const REPLAY_HEADER_BYTES = 32 // Four integers, then left/right/bottom/top as floats.
export const BONE_STRIDE = 7 // Local translation and unit quaternion.
export const WRIST_TRAVEL = .63 // Body-relative wrists travel within the teacher card.

export function recordedBones(hand) {
  return [hand.cuff, hand.wrist, ...new Set(hand.segments.flatMap(({ bone, from }) =>
    [1, 5, 9, 13, 17].includes(from) ? [bone.parent, bone] : [bone]))]
}

export function recordedStride(hands) {
  return hands.reduce((count, hand) => count + 1 + recordedBones(hand).length * BONE_STRIDE, 0)
}
