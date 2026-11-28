import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, MathUtils, Object3D, PlaneGeometry, SRGBColorSpace, Vector3 } from 'three'
import { GATES, ROAD, ROAD_HALF, SHORE, SPUR, groundHeight, roadDistance, shoreDistance } from './course.js'

const skyVertex = `
  varying vec3 point;
  void main() {
    point = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const skyFragment = `
  varying vec3 point;
  void main() {
    vec3 ray = normalize(point - cameraPosition);
    vec3 sun = normalize(vec3(-0.52, 0.105, -1.0));
    float facing = max(0.0, dot(ray, sun));
    float h = smoothstep(-0.035, 0.64, ray.y);
    vec3 sky = mix(vec3(0.52, 0.36, 0.36), vec3(0.11, 0.17, 0.28), h);
    sky += vec3(0.31, 0.135, 0.052) * pow(facing, 11.0) * (1.0 - h);
    sky += vec3(0.88, 0.53, 0.25) * smoothstep(0.99931, 0.9996, facing);
    gl_FragColor = vec4(sky, 1.0);
    #include <colorspace_fragment>
  }
`

const seaFragment = `
  varying vec3 point;
  uniform float time;
  void main() {
    float dist = distance(point, cameraPosition);
    float haze = smoothstep(34.0, 245.0, dist);
    vec3 sea = mix(vec3(0.065, 0.14, 0.17), vec3(0.34, 0.28, 0.30), haze);
    float bands = sin(point.z * 1.9 + point.x * 0.23 + sin(point.x * 0.22 + time * 0.4) * 1.1 + time * 0.8);
    sea += vec3(0.055, 0.079, 0.075) * smoothstep(0.55, 0.98, bands) * (1.0 - haze);
    vec3 ray = normalize(point - cameraPosition);
    sea += vec3(0.24, 0.13, 0.06) * pow(max(dot(ray.xz, vec2(-0.46, -0.89)), 0.0), 22.0) * haze;
    gl_FragColor = vec4(sea, 1.0);
    #include <colorspace_fragment>
  }
`

function Sea() {
  const uniforms = useMemo(() => ({ time: { value: 0 } }), [])
  useFrame(({ clock }) => { uniforms.time.value = clock.elapsedTime })
  return (
    <>
      <mesh frustumCulled={false} renderOrder={-10}>
        <sphereGeometry args={[420, 32, 16]} />
        <shaderMaterial vertexShader={skyVertex} fragmentShader={skyFragment} side={1} depthWrite={false} />
      </mesh>
      <mesh position={[0, -0.9, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[640, 640]} />
        <shaderMaterial vertexShader={skyVertex} fragmentShader={seaFragment} uniforms={uniforms} />
      </mesh>
    </>
  )
}

function terrainMesh() {
  const geometry = new PlaneGeometry(192, 210, 128, 140)
  geometry.rotateX(-Math.PI / 2)
  const positions = geometry.attributes.position
  const colors = []
  const basalt = new Color('#393c45')
  const scree = new Color('#756859')
  const meadow = new Color('#59634c')
  const color = new Color()
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i)
    const coast = shoreDistance(x, z)
    positions.setY(i, groundHeight(x, z, coast))
    const mottling = Math.sin(x * 0.26 + z * 0.097) * Math.cos(z * 0.145) * 0.5 + 0.5
    color.copy(basalt).lerp(scree, MathUtils.smoothstep(coast, 3, 9) * (0.37 + mottling * 0.32))
    color.lerp(meadow, MathUtils.smoothstep(coast, 8, 20) * (0.48 + mottling * 0.43))
    color.multiplyScalar(0.92 + 0.13 * seed(i))
    colors.push(color.r, color.g, color.b)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}

function roadStrip(offset, halfWidth, lift, points = ROAD, loop = true) {
  const geometry = new BufferGeometry()
  const vertices = [], indices = []
  const last = points.length - 1
  for (let i = 0; i <= last; i++) {
    const next = loop ? (i + 1) % last : Math.min(i + 1, last)
    const previous = loop ? (i + last - 1) % last : Math.max(i - 1, 0)
    const forward = points[next].clone().sub(points[previous]).normalize()
    for (const side of [-1, 1]) {
      const across = offset + side * halfWidth
      const x = points[i].x - forward.z * across
      const z = points[i].z + forward.x * across
      vertices.push(x, groundHeight(x, z) + lift, z)
    }
    const a = i * 2
    if (i < last) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
  }
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function Ground() {
  const meshes = useMemo(() => {

    return {
      terrain: terrainMesh(),
      shoulder: roadStrip(0, ROAD_HALF + 0.48, 0.038),
      spur: roadStrip(0, 2.1, 0.047, SPUR, false),
      road: roadStrip(0, ROAD_HALF, 0.063),
      edges: [-1, 1].map(s => roadStrip((ROAD_HALF - 0.23) * s, 0.055, 0.082)),

    }
  }, [])
  // R3F disposes the mesh materials; these separately constructed buffers have explicit owners.
  useEffect(() => () => [meshes.terrain, meshes.shoulder, meshes.spur, meshes.road, ...meshes.edges]
    .forEach(geometry => geometry.dispose()), [meshes])

  return (
    <>
      <mesh geometry={meshes.terrain}><meshStandardMaterial vertexColors roughness={1} /></mesh>
      <mesh geometry={meshes.shoulder}><meshStandardMaterial color="#6c6458" roughness={1} /></mesh>
      <mesh geometry={meshes.spur}><meshStandardMaterial color="#8b7d67" roughness={1} /></mesh>
      <mesh geometry={meshes.road}><meshStandardMaterial color="#817b71" roughness={0.96} /></mesh>
      {meshes.edges.map(geometry => <mesh key={geometry.uuid} geometry={geometry}><meshStandardMaterial color="#a8a08b" /></mesh>)}
    </>
  )
}

const seed = (i) => {
  const value = Math.sin(i * 127.1 + 84.1) * 43758.5453
  return value - Math.floor(value)
}

function Basalt() {
  const mesh = useRef(null)
  const rocks = useMemo(() => {
    const items = []
    for (const [i, [ax, az]] of SHORE.entries()) {
      const [bx, bz] = SHORE[(i + 1) % SHORE.length]
      for (let n = 0; n < 12; n++) {
        const mix = n / 12
        const key = i * 44 + n * 3
        const x = MathUtils.lerp(ax, bx, mix) + (seed(key) - 0.5) * 9
        const z = MathUtils.lerp(az, bz, mix) + (seed(key + 1) - 0.5) * 9
        const size = 1.2 + seed(key + 2) * 3.1
        items.push([x, z, size, key])
      }
    }
    for (let i = 1; i < 95; i++) {
      const x = (seed(i * 4) - 0.5) * 130
      const z = (seed(i * 4 + 2) - 0.5) * 150
      if (shoreDistance(x, z) > 11 && roadDistance(x, z) > 5.3) items.push([x, z, 0.18 + seed(i) * 0.38, i])
    }
    return items
  }, [])
  useEffect(() => {
    const transform = new Object3D()
    rocks.forEach(([x, z, size, key], i) => {
      transform.position.set(x, groundHeight(x, z) + size * 0.18, z)
      transform.rotation.set(seed(key) * 0.25, seed(key + 1) * Math.PI, seed(key + 2) * 0.32)
      transform.scale.set(size * 1.13, size * 0.82, size)
      transform.updateMatrix()
      mesh.current.setMatrixAt(i, transform.matrix)
      mesh.current.setColorAt(i, new Color().setRGB(0.41, 0.43, 0.47).multiplyScalar(0.64 + seed(key + 3) * 0.48))
    })
    mesh.current.instanceMatrix.needsUpdate = true
    mesh.current.instanceColor.needsUpdate = true
    mesh.current.computeBoundingSphere()
  }, [rocks])
  return <instancedMesh ref={mesh} args={[null, null, rocks.length]}>
    <dodecahedronGeometry args={[1, 0]} />
    <meshStandardMaterial flatShading roughness={1} />
  </instancedMesh>
}

function CoastalGrass() {
  const ref = useRef(null)
  const tufts = useMemo(() => {
    const items = []
    for (let i = 0; i < 70; i++) {
      const x = (seed(i * 13 + 8) - 0.5) * 137
      const z = (seed(i * 19 + 5) - 0.5) * 154
      if (shoreDistance(x, z) < 10 || roadDistance(x, z) < 5.6) continue
      for (let j = 0; j < 62; j++) {
        const key = i * 62 + j
        const px = x + (seed(key * 3 + 29) - 0.5) * 12
        const pz = z + (seed(key * 3 + 30) - 0.5) * 8
        if (roadDistance(px, pz) > 4.65) items.push([px, pz, 0.21 + seed(key) * 0.48, key])
      }
    }
    return items
  }, [])

  useEffect(() => {
    const object = new Object3D()
    const olive = new Color('#747557'), dune = new Color('#c1a574')
    tufts.forEach(([x, z, height, key], index) => {
      object.position.set(x, groundHeight(x, z) + height * 0.4, z)
      object.rotation.set(0.18, seed(key + 7) * 6.28, 0.29)
      object.scale.set(height * 0.28, height, height * 0.28)
      object.updateMatrix()
      ref.current.setMatrixAt(index, object.matrix)
      ref.current.setColorAt(index, olive.clone().lerp(dune, seed(key * 2 + 4) * 0.72))
    })
    ref.current.instanceMatrix.needsUpdate = true
    ref.current.instanceColor.needsUpdate = true
    ref.current.computeBoundingSphere()
  }, [tufts])
  return <instancedMesh ref={ref} args={[null, null, tufts.length]}>
    <coneGeometry args={[1, 1, 3]} />
    <meshStandardMaterial flatShading roughness={1} />
  </instancedMesh>
}

function Lighthouse() {
  return (
    <group position={[47, groundHeight(47, -29), -29]}>
      <mesh position-y={0.35}><cylinderGeometry args={[2.7, 3.3, 0.75, 10]} /><meshStandardMaterial color="#41424b" /></mesh>
      <mesh position-y={4.05}><cylinderGeometry args={[1.16, 1.86, 7.5, 10]} /><meshStandardMaterial color="#b7a897" flatShading /></mesh>
      <mesh position-y={6.5}><cylinderGeometry args={[1.29, 1.42, 1.55, 10]} /><meshStandardMaterial color="#864d44" /></mesh>
      <mesh position-y={7.9}><cylinderGeometry args={[1.61, 1.61, 0.25, 10]} /><meshStandardMaterial color="#343642" /></mesh>
      <mesh position-y={8.64}><cylinderGeometry args={[0.96, 0.96, 1.3, 10]} /><meshBasicMaterial color="#efc88b" /></mesh>
      <mesh position-y={9.65}><coneGeometry args={[1.55, 1.28, 10]} /><meshStandardMaterial color="#44424d" /></mesh>
    </group>
  )
}

function SeaStacks() {
  return (
    <group>
      {[[-90, -55, 12, 7], [-103, -68, 8, 5], [-87, -71, 5, 3], [7, -107, 6, 5], [-11, -121, 4, 7]].map(([x, z, height, width]) => (
        <mesh key={x} position={[x, height * 0.19 - 0.9, z]} scale={[width, height * 0.73, width * 0.82]} rotation-y={x}>
          <dodecahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color="#454653" flatShading roughness={1} />
        </mesh>
      ))}
    </group>
  )
}

function PortalLandmark({ index }) {
  const color = ['#984b3d', '#55606d', '#71898b', '#ba8256', '#a28968'][index]
  return <group position={[5.8, 0, -2]}>
    <mesh position-y={0.3}><cylinderGeometry args={[1.2, 1.45, 0.6, 8]} /><meshStandardMaterial color="#37373b" /></mesh>
    {index === 0 && <mesh position-y={1.67}><cylinderGeometry args={[0.4, 0.82, 2.6, 7]} /><meshStandardMaterial color={color} /></mesh>}
    {index === 1 && [-0.67, 0, 0.64].map((x, i) => <mesh key={x} position={[x, 1.3 + i * 0.23, 0]}>
      <cylinderGeometry args={[0.42, 0.55, 1.9 + i * 0.46, 6]} /><meshStandardMaterial color={color} />
    </mesh>)}
    {index === 2 && [-0.53, 0.53].map((x, i) => <mesh key={x} position={[x, 1.7, 0]} rotation-z={i ? 0.3 : -0.3}>
      <boxGeometry args={[0.43, 2.5, 0.72]} /><meshStandardMaterial color={color} />
    </mesh>)}
    {index === 3 && <mesh position-y={1.95} rotation-z={0.5}><torusGeometry args={[1, 0.2, 8, 28]} /><meshStandardMaterial color={color} /></mesh>}
    {index === 4 && <mesh position-y={2.1}><octahedronGeometry args={[1.18]} /><meshStandardMaterial color={color} flatShading /></mesh>}
  </group>
}

function PortalSign({ title }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 128
    const context = canvas.getContext('2d')
    context.fillStyle = '#332519'
    context.fillRect(0, 0, 512, 128)
    context.strokeStyle = '#ffc079'
    context.lineWidth = 5
    context.strokeRect(3, 3, 506, 122)
    context.fillStyle = '#ffdcac'
    context.textAlign = 'center'
    context.font = 'bold 37px system-ui'
    context.fillText(title, 256, 76, 478)
    const result = new CanvasTexture(canvas)
    result.colorSpace = SRGBColorSpace
    return result
  }, [title])
  useEffect(() => () => texture.dispose(), [texture])
  return <sprite position={[0, 2.15, 1.2]} scale={[3.05, 0.763, 1]}>
    <spriteMaterial map={texture} toneMapped={false} />
  </sprite>
}

export function GateMarkers() {
  return GATES.map((gate, index) => {
    const light = '#ffbc62'
    return (
      <group key={gate.name} position={[gate.x, gate.y, gate.z]} rotation-y={-gate.yaw}>
        <PortalLandmark index={index} />
        <PortalSign title={gate.name} />
        {[-1, 1].map(side => (
          <group key={side} position-x={side * (ROAD_HALF + 0.19)}>
            <mesh position-y={0.25}><boxGeometry args={[0.78, 0.58, 0.78]} /><meshStandardMaterial color="#4e4546" /></mesh>
            <mesh position-y={1.85}><boxGeometry args={[0.29, 3.4, 0.34]} /><meshStandardMaterial color="#272830" /></mesh>
            <mesh position-y={3.3}><boxGeometry args={[0.52, 0.45, 0.57]} /><meshBasicMaterial color={light} /></mesh>
            
          </group>
        ))}
        <mesh position-y={3.65}><boxGeometry args={[ROAD_HALF * 2 + 0.65, 0.16, 0.24]} /><meshStandardMaterial color="#37353a" /></mesh>
        <mesh position={[0, 3.65, 0.147]}><boxGeometry args={[ROAD_HALF * 2 + 0.62, 0.08, 0.03]} /><meshBasicMaterial color={light} /></mesh>

      </group>
    )
  })
}

export default function Headland() {
  return (
    <>
      <fog attach="fog" args={['#a08482', 70, 206]} />
      <hemisphereLight args={['#d9ddf6', '#8e7770', 2.0]} />
      <directionalLight color="#ffd2ad" intensity={2.15} position={new Vector3(-45, 32, -42)} />
      <Sea />
      <Ground />
      <Basalt />
      <CoastalGrass />
      <SeaStacks />
      <Lighthouse />
    </>
  )
}
