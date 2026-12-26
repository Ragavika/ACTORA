import { useCallback, useRef, useState } from 'react'
import api from '../services/api'

export function useAudioRecorder() {
  const [status, setStatus] = useState('idle')
  const recorderRef = useRef(null)
  const streamRef = useRef(null)

  const start = useCallback(async (duration = 5000) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone recording is not supported by this browser.')
    }

    setStatus('recording')
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    streamRef.current = stream
    const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
      .find(type => MediaRecorder.isTypeSupported(type))
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream)
    recorderRef.current = recorder

    return new Promise((resolve, reject) => {
      const chunks = []
      recorder.ondataavailable = event => {
        if (event.data.size > 0) chunks.push(event.data)
      }
      recorder.onerror = event => {
        stream.getTracks().forEach(track => track.stop())
        streamRef.current = null
        recorderRef.current = null
        setStatus('error')
        reject(event.error || new Error('Recording failed'))
      }
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type })
        stream.getTracks().forEach(track => track.stop())
        streamRef.current = null
        recorderRef.current = null
        setStatus(blob.size ? 'recorded' : 'error')
        resolve(blob)
      }

      recorder.start()
      window.setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop()
      }, duration)
    })
  }, [])

  const stop = useCallback(() => {
    if (recorderRef.current?.state !== 'inactive') recorderRef.current?.stop()
  }, [])

  const send = useCallback(async (blob) => {
    if (!blob) throw new Error('No audio recording is available.')
    setStatus('sending')
    const form = new FormData()
    const extension = blob.type.includes('webm')
      ? 'webm'
      : blob.type.includes('ogg')
        ? 'ogg'
        : blob.type.includes('mp4')
          ? 'm4a'
          : 'wav'
    form.append('audio', blob, `recording.${extension}`)
    try {
      const response = await api.post('/voice/process', form)
      setStatus('done')
      return response.data
    } catch (error) {
      setStatus('error')
      throw error
    }
  }, [])

  return { start, stop, send, status }
}
