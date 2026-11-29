import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useHandTracking } from './useHandTracking.js'

const CameraContext = createContext(null)
const CAMERA_OFF = { page: null, navigation: false, token: null }

export function CameraSession({ path, children }) {
  const source = useRef(null)
  const [camera, setCamera] = useState(CAMERA_OFF)
  const request = camera.navigation || camera.page === path ? camera.token : null
  const tracking = useHandTracking(source, request, path === '/practice' || path.startsWith('/level/') || path === '/dev/checker')

  useEffect(() => {
    setCamera(current => current.page && current.page !== path ? { ...current, page: null } : current)
  }, [path])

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

  return <CameraContext.Provider value={{ ...tracking, startCamera, stopCamera, releasePageCamera, toggleNavigation,
    navigation: camera.navigation }}>
    <video ref={source} muted playsInline aria-hidden="true" className="tracking-source" />
    {children}
  </CameraContext.Provider>
}

export function useCameraSession() {
  return useContext(CameraContext)
}
