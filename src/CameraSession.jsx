import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useHandTracking } from './useHandTracking.js'

const CameraContext = createContext(null)

export function CameraSession({ path, children }) {
  const source = useRef(null)
  const [pageRequest, setPageRequest] = useState(null)
  const request = pageRequest?.path === path ? pageRequest.token : null
  const tracking = useHandTracking(source, request)

  useEffect(() => {
    setPageRequest(current => current?.path === path ? current : null)
  }, [path])

  function startCamera() {
    setPageRequest({ path, token: Symbol('camera session') })
  }

  const stopCamera = useCallback(() => setPageRequest(null), [])

  return <CameraContext.Provider value={{ ...tracking, startCamera, stopCamera }}>
    <video ref={source} muted playsInline aria-hidden="true" className="tracking-source" />
    {children}
  </CameraContext.Provider>
}

export function useCameraSession() {
  return useContext(CameraContext)
}
