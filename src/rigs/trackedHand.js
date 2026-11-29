import { createPracticePose } from './practicePose.js'
import { HOLD_MS } from '../handIdentity.js'
import { Quaternion, Vector3 } from 'three'
import { applyPalmFrame, updateHandRig } from './poseSolver.js'

const SCENE_UP = new Vector3(0, 1, 0)
const POSE_HOLD_MS = 220
const HAND_FADE_SECONDS = 0.18

function setHandOpacity(material, opacity) {
  material.opacity = opacity
  material.visible = opacity > 0
  const transparent = opacity > 0 && opacity < 1
  if (material.transparent !== transparent) {
    material.transparent = transparent
    material.depthWrite = !transparent
    material.needsUpdate = true
  }
}

export function createTrackedHand(rig, material, pose) {
  const { label, cuff, wrist, segments } = rig
  let consumedMs = null
  let validAt = null
  let accepted = false
  let livePose
  const cuffPosition = cuff.position.clone()
  const local = new Vector3()
  let positioned = false
  return {
    label, cuff, wrist, segments,
    isVisible: () => material.visible,
    everTracked: () => validAt !== null,
    getBindPoints() {
      const points = [wrist.getWorldPosition(new Vector3())]
      for (const { bone, child, from, to } of segments) {
        points[from] = bone.getWorldPosition(new Vector3())
        points[to] = child.getWorldPosition(new Vector3())
      }
      return points
    },
    practiceRatios(profile) {
      if (!profile) return null
      const bind = this.getBindPoints()
      const width = bind[5].distanceTo(bind[17])
      return Object.fromEntries(segments.map(({from,to}) => [from,
        profile[from] * width / bind[from].distanceTo(bind[to])]))
    },
    updatePractice(track, now, delta, ratios, placement) {
      if (!track) {
        if (positioned) setHandOpacity(material, 0)
        return
      }
      livePose ??= createPracticePose(rig)
      if (track.reassigned && consumedMs !== track.lastSeenMs) {
        livePose.reset()
        positioned = false
      }
      if (track.detected && now - track.receivedMs <= HOLD_MS) {
        if (livePose.update(track.worldLandmarks, ratios, delta)) {
          validAt = track.receivedMs
          consumedMs = track.lastSeenMs
          if (placement) {
            local.set(...placement)
            if (positioned) cuff.position.lerp(cuff.parent.worldToLocal(local), 1 - Math.exp(-18 * delta))
            else cuff.position.copy(cuff.parent.worldToLocal(local))
            cuff.updateWorldMatrix(false, true)
          }
          positioned = true
        }
      }
      const opacity = validAt === null ? 1 : Math.max(0, 1 - Math.max(0, now - validAt - HOLD_MS) / 180)
      setHandOpacity(material, opacity)
    },
    setTrackingActive(active) {
      consumedMs = null
      validAt = null
      accepted = false
      positioned = false
      livePose?.reset()
      cuff.position.copy(cuffPosition)
      setHandOpacity(material, 1)
      if (!active) {
        pose?.reset()
        updateHandRig(rig, undefined, 1)
      }
    },
    updateTracking(track, now, delta) {
      // The resolver only creates a track after a detection. Until then,
      // keep this side's neutral preview visible, including during startup.
      if (!track) return

      const fresh = track.lastSeenMs !== consumedMs
      if (fresh) {
        consumedMs = track.lastSeenMs
        accepted = pose ? pose.accept(track.worldLandmarks, consumedMs) : true
        if (accepted) validAt = track.receivedMs ?? now
      }
      // A slow worker is not evidence of loss. Start fading only when a
      // subsequent result misses this hand or fails pose validation.
      const holding = validAt === null || (track.detected && accepted)
      const age = holding ? 0 : Math.max(0, now - validAt)
      const opacity = 1 - Math.min(1, Math.max(0, age - POSE_HOLD_MS) / (1000 * HAND_FADE_SECONDS))
      setHandOpacity(material, opacity)
      if (import.meta.env?.DEV) track.poseStatus = { sampleMs: consumedMs, accepted: track.detected && accepted, validAt, opacity }
      if (validAt === null || opacity === 0) return
      if (pose) pose.display(delta)
      else updateHandRig(rig, track.worldLandmarks, delta)
    },
    showRecordedPose(landmarks) {
      setHandOpacity(material, landmarks ? 1 : 0)
      if (landmarks) updateHandRig(rig, landmarks, 1)
    },
    setRecordedOpacity(opacity) {
      setHandOpacity(material, opacity)
    },
    applyFixture(landmarks) {
      if (pose) pose.fixture(landmarks)
      else updateHandRig(rig, landmarks, 1)
    },
    posePalm(yaw) {
      pose?.reset()
      for (const { bone, bindLocal } of segments) bone.quaternion.copy(bindLocal)
      const frame = new Quaternion().setFromAxisAngle(SCENE_UP, yaw).multiply(rig.frontPalmFrame)
      applyPalmFrame(rig, frame, 1)
      rig.restElapsed = 0
    },
  }
}
