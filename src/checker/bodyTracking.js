const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm'
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task'
const JOINTS = [11,12,23,24,0,15,16]

export async function createBodyTracker() {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision')
  const inWorker = typeof document === 'undefined'
  const files = await FilesetResolver.forVisionTasks(WASM, inWorker)
  // The module worker caches dynamic imports. MediaPipe clears its factory
  // after making the hand task, so the pose task needs its own loader URL.
  if (inWorker) files.wasmLoaderPath += '?task=pose'
  const detector = await PoseLandmarker.createFromOptions(files, {
    ...(inWorker ? { canvas: new OffscreenCanvas(1, 1) } : {}),
    baseOptions: { modelAssetPath: MODEL }, runningMode: 'VIDEO', numPoses: 1,
  })
  let last = -Infinity, current = null
  return {
    sample(frame, timestamp, everyFrame) {
      if (!everyFrame && timestamp - last < 64) return current
      last = timestamp
      const result = detector.detectForVideo(frame, timestamp)
      const pose = result.landmarks[0]
      const world = result.worldLandmarks[0]
      const points = input => JOINTS.map(i => [input[i].x,input[i].y,input[i].z])
      current = pose && world && pose[11].visibility > .5 && pose[12].visibility > .5
        ? { body: points(pose), bodyWorld: points(world) } : null
      return current
    },
    close: () => detector.close(),
  }
}
