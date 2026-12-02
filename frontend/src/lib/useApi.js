import { useCallback, useEffect, useState } from 'react'
import { api } from './api'

/** Fetch `path` and re-fetch when it changes. Returns { data, error, loading, reload, setData }. */
export function useApi(path, { skip = false } = {}) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(!skip)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (skip || !path) return undefined
    let alive = true
    setLoading(true)
    api(path)
      .then((d) => { if (alive) { setData(d); setError(null) } })
      .catch((e) => { if (alive) setError(e.message) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [path, skip, nonce])

  const reload = useCallback(() => setNonce((n) => n + 1), [])
  return { data, error, loading, reload, setData }
}
