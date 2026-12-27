import { useCallback, useRef, useState } from 'react'
import api from '../services/api'

export function useAudioRecorder() {
  const [status, setStatus] = useState('idle')
  const recorderRef = useRef(null)
  const streamRef = useRef(null)

  const start = useCallback(async (duration = 10000) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone recording is not supported by this browser.')
    }

    setStatus('recording')
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (error) {
      setStatus('error')
      if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
        throw new Error('Microphone access is blocked. Allow it for this site in your browser settings, then reload.')
      }
      if (error?.name === 'NotFoundError') {
        throw new Error('No microphone was found. Connect or enable a microphone, then try again.')
      }
      throw error
    }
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

  const send = useCallback(async (blob, schedule = {}) => {
    if (!blob) throw new Error('No audio recording is available.')
    const deadline = schedule.deadline ? new Date(schedule.deadline) : null
    if (deadline && Number.isNaN(deadline.getTime())) {
      throw new Error('Choose a valid deadline date and time.')
    }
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
    if (deadline) form.append('due_at', deadline.toISOString())
    if (schedule.timezone) form.append('timezone', schedule.timezone)
    if (schedule.frequency) form.append('frequency', schedule.frequency)
    if (schedule.weekdays) form.append('weekdays', JSON.stringify(schedule.weekdays))
    if (schedule.conversationId) form.append('conversation_id', schedule.conversationId)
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
