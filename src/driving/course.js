import { CatmullRomCurve3, MathUtils, Vector3 } from 'three'

export const SHORE = [
  [-72, 75], [-80, 42], [-71, 8], [-80, -23], [-67, -63],
  [-49, -82], [-20, -89], [13, -83], [43, -71], [55, -47],
  [69, -29], [64, -6], [74, 21], [63, 53], [37, 76], [5, 83], [-30, 78],
]

const ROAD_POINTS = [
  [-14, 53], [-14, 20], [-15, -7], [-31, -28], [-44, -50],
  [-32, -65], [-7, -67], [20, -54], [36, -35], [34, -20],
  [20, -17], [11, -30], [1, -30], [0, -13], [15, 4],
  [36, 23], [38, 41], [23, 58], [-2, 64],
]
export const ROAD_HALF = 3.6
const path = new CatmullRomCurve3(ROAD_POINTS.map(([x, z]) => new Vector3(x, 0, z)), true, 'centripetal')
path.arcLengthDivisions = 850
export const ROAD = path.getSpacedPoints(490)
export const SPUR = new CatmullRomCurve3(
  [[-14, 20], [-29, 19], [-45, 8], [-48, -10], [-39, -22], [-31, -28]]
    .map(([x, z]) => new Vector3(x, 0, z)),
).getSpacedPoints(110)
const tracks = [...ROAD, ...SPUR]

export function shoreDistance(x, z) {
  let distance = Infinity
  let inside = false
  for (let i = 0; i < SHORE.length; i++) {
    const [ax, az] = SHORE[i]
    const [bx, bz] = SHORE[(i + 1) % SHORE.length]
    const dx = bx - ax, dz = bz - az
    const along = MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1)
    distance = Math.min(distance, (x - ax - along * dx) ** 2 + (z - az - along * dz) ** 2)
    if ((az > z) !== (bz > z) && x < ax + (z - az) * dx / dz) inside = !inside
  }
  return Math.sqrt(distance) * (inside ? 1 : -1)
}

export function groundHeight(x, z, coast = shoreDistance(x, z)) {
  const shelves = -3.1 + 2.0 * MathUtils.smoothstep(coast, -6, 1) +
    1.9 * MathUtils.smoothstep(coast, 2, 7) + 2.4 * MathUtils.smoothstep(coast, 8, 14)
  const rolling = 0.57 * Math.sin(x * 0.085 + z * 0.046) + 0.48 * Math.cos(z * 0.092)
  const bluff = 1.55 * Math.exp(-((x + 49) ** 2 + (z + 6) ** 2) / 215)
  return shelves + MathUtils.smoothstep(coast, 6, 17) * (rolling + bluff)
}

export function roadDistance(x, z) {
  let distanceSq = Infinity
  for (const point of tracks) distanceSq = Math.min(distanceSq, (point.x - x) ** 2 + (point.z - z) ** 2)
  return Math.sqrt(distanceSq)
}

function nearestOnRoad(x, z) {
  return ROAD.reduce((best, point, i) =>
    point.distanceToSquared({ x, y: 0, z }) < ROAD[best].distanceToSquared({ x, y: 0, z }) ? i : best, 0)
}

export const GATES = [
  ['Headland Gate', -14, 29], ['Basalt Bend', -40, -43], ['North Lookout', 13, -58],
  ['Lantern Hairpin', 32, -20], ['Harbor Return', 36, 36],
].map(([name, x, z]) => {
  const index = nearestOnRoad(x, z)
  const point = ROAD[index]
  const forward = ROAD[index + 1].clone().sub(ROAD[index - 1]).normalize()
  return { name, x: point.x, z: point.z, 
    yaw: Math.atan2(forward.x, -forward.z), y: groundHeight(point.x, point.z) }
})

export const SPAWN = { x: -14, z: 36, yaw: Math.atan2(GATES[0].x + 14, 36 - GATES[0].z) }
