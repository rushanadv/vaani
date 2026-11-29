import { Quaternion } from 'three'

// Local quaternions authored for Elena FF's right hand. Order follows the
// adapter's thumb, index, middle, ring and pinky chains, base to tip.
const REACH_ROTATIONS = [
  [-.209486,-.232483,-.334736,.888830], [.015232,-.122699,.303905,.944645], [.017002,.045546,.210968,.976283],
  [-.258929,-.101252,-.139016,.950462], [.040741,-.082390,.040533,.994942], [-.009818,.001102,.040174,.999144],
  [-.020353,-.026990,.205130,.978151], [.152939,.012648,.520011,.840261], [.060970,.008220,.362569,.929924],
  [.208058,-.056978,.157341,.963696], [.080079,.006523,.562434,.822930], [.075401,-.002355,.377911,.922764],
  [.417276,-.239762,.017090,.876415], [.148491,.054039,.482715,.861404], [.008773,.100613,.406138,.908214],
]

// How far each chain moves from its open bind pose toward the authored curl.
// A relaxed reach: index softly extended, the others progressively curved.
const CURL = [.8, 1, .6, .66, .72]
const target = new Quaternion()

export function poseReach(hand) {
  hand.cuff.quaternion.set(.494596, .492591, .416191, .582679).normalize()
  hand.segments.forEach(({ bone, bindLocal }, i) => {
    target.fromArray(REACH_ROTATIONS[i]).normalize()
    bone.quaternion.copy(bindLocal).slerp(target, CURL[Math.floor(i / 3)])
  })
  hand.cuff.updateWorldMatrix(true, true)
}
