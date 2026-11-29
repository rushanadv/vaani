import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useHandTracking } from './useHandTracking.js'

const CameraContext = createContext(null)
const CAMERA_OFF = { page: null, navigation: false, token: null }

export function CameraSession({ path, children }) {
  const source = useRef(null)
  const [camera, setCamera] = useState(CAMERA_OFF)
  const [driveLevelActive, setDriveLevelActive] = useState(false)
  const isDrive = path === '/drive'
  const request = (!isDrive && camera.navigation) || (camera.page === path && (!isDrive || driveLevelActive))
    ? camera.token
    : null
  const needsBody = path === '/practice' || path.startsWith('/level/') || path === '/dev/checker' || (isDrive && driveLevelActive)
  const tracking = useHandTracking(source, request, needsBody)

  useEffect(() => {
    setCamera(current => current.page && current.page !== path ? { ...current, page: null } : current)
    if (!isDrive) setDriveLevelActive(false)
  }, [path, isDrive])

  function startCamera() {
    setCamera(current => ({
      ...current,
      page: path,
      token: request && tracking.status !== 'error' ? request : Symbol('page camera'),
    }))
  }

  function toggleNavigation() {
    setCamera(current => current.navigation ? { ...current, navigation: false } : {
      ...current,
      navigation: true,
      token: request && tracking.status !== 'error' ? request : Symbol('navigation camera'),
    })
  }

  const stopCamera = useCallback(() => setCamera(CAMERA_OFF), [])
  const releasePageCamera = useCallback(() => setCamera(current => ({ ...current, page: null })), [])

  return <CameraContext.Provider value={{
    ...tracking, startCamera, stopCamera, releasePageCamera, toggleNavigation,
    setDriveLevelActive, navigation: camera.navigation,
  }}>
    <video ref={source} muted playsInline aria-hidden="true" className="tracking-source" />
    {children}
  </CameraContext.Provider>
}

export function useCameraSession() {
  return useContext(CameraContext)
}
