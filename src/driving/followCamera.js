// Adapted from Bruno Simon's View.js (folio-2025, MIT). See public/folio-2025-license.txt.
import { MathUtils, Vector3 } from 'three'

export function createFollowCamera() {
  const focus = new Vector3()
  const offset = new Vector3()
  // Open the same orbital camera slightly wider so the nearest portal fits at spawn.
  const baseZoom = 0.19
  let zoom = baseZoom
  return function follow(camera, position, aspect, dt, reset) {
    const x = focus.x, z = focus.z
    const blend = reset ? 1 : Math.min(dt, 1 / 30) * 10
    focus.x = MathUtils.lerp(x, position.x, blend)
    focus.z = MathUtils.lerp(z, position.z, blend)
    focus.y = position.y - 1.18
    const speed = reset || !dt ? 0 : Math.hypot(focus.x - x, focus.z - z) / dt
    zoom = MathUtils.lerp(zoom, Math.max(0, baseZoom - 0.4 * MathUtils.smoothstep(speed, 5, 40)), blend)
    const overflow = Math.max(1, (16 / 9) / aspect) - 1
    const radius = MathUtils.lerp(15, 30 + overflow * 9, 1 - zoom)
    offset.setFromSphericalCoords(radius, Math.PI * 0.31, Math.PI * 0.25)
    camera.position.copy(focus).add(offset)
    camera.lookAt(focus)
  }
}
