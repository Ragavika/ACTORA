import { useState, useCallback } from 'react'
import api from '../services/api'

export function useVoice() {
  const [status, setStatus] = useState('idle')
  const [result, setResult] = useState(null)

  const start = async () => {
    setStatus('listening')
    try {
      const res = await api.post('/voice/process', { audio: null })
      setResult(res.data)
      setStatus('done')
    } catch (e) {
      setStatus('error')
    }
  }

  return { start, status, result }
}
