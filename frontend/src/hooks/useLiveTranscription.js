import { useCallback, useEffect, useRef, useState } from 'react'
import api from '../services/api'

const WORKLET_SOURCE = `
class MicProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.chunks = []
    this.length = 0
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0]
    if (!channel || !channel.length) return true
    this.chunks.push(new Float32Array(channel))
    this.length += channel.length
    if (this.length >= 1024) {
      const block = new Float32Array(this.length)
      let offset = 0
      for (const chunk of this.chunks) {
        block.set(chunk, offset)
        offset += chunk.length
      }
      this.chunks = []
      this.length = 0
      this.port.postMessage(block, [block.buffer])
    }
    return true
  }
}
registerProcessor('actora-mic-processor', MicProcessor)
`

class Resampler {
  constructor(inputRate, outputRate) {
    this.step = inputRate / outputRate
    this.buffer = new Float32Array(0)
    this.position = 0
  }

  push(chunk) {
    const merged = new Float32Array(this.buffer.length + chunk.length)
    merged.set(this.buffer)
    merged.set(chunk, this.buffer.length)
    const samples = []
    let position = this.position
    while (position + this.step <= merged.length) {
      const start = Math.floor(position)
      const end = Math.min(Math.floor(position + this.step), merged.length)
      let sum = 0
      for (let index = start; index < end; index += 1) sum += merged[index]
      samples.push(sum / Math.max(1, end - start))
      position += this.step
    }
    const keepFrom = Math.floor(position)
    this.buffer = merged.slice(keepFrom)
    this.position = position - keepFrom

    const pcm = new Int16Array(samples.length)
    for (let index = 0; index < samples.length; index += 1) {
      const sample = Math.max(-1, Math.min(1, samples[index]))
      pcm[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
    }
    return pcm
  }
}

export function useLiveTranscription() {
  const [status, setStatus] = useState('idle')
  const [transcript, setTranscript] = useState('')
  const [interim, setInterim] = useState('')
  const socketRef = useRef(null)
  const audioContextRef = useRef(null)
  const streamRef = useRef(null)
  const workletRef = useRef(null)
  const transcriptRef = useRef('')
  const finishRef = useRef(null)
  const finishTimerRef = useRef(null)

  const stopCapture = useCallback(() => {
    if (workletRef.current) {
      workletRef.current.port.onmessage = null
      workletRef.current.disconnect()
      workletRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop())
      streamRef.current = null
    }
    if (audioContextRef.current) {
      const context = audioContextRef.current
      audioContextRef.current = null
      void context.close()
    }
  }, [])

  const finish = useCallback((nextStatus = 'done') => {
    if (finishTimerRef.current) {
      window.clearTimeout(finishTimerRef.current)
      finishTimerRef.current = null
    }
    const socket = socketRef.current
    socketRef.current = null
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close()
    stopCapture()
    setStatus(nextStatus)
    if (finishRef.current) {
      const resolve = finishRef.current
      finishRef.current = null
      resolve(transcriptRef.current.trim())
    }
  }, [stopCapture])

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
      throw new Error('Live microphone transcription is not supported by this browser.')
    }
    const apiUrl = new URL(api.defaults.baseURL)
    apiUrl.protocol = apiUrl.protocol === 'https:' ? 'wss:' : 'ws:'
    apiUrl.pathname = `${apiUrl.pathname.replace(/\/$/, '')}/voice/transcribe`
    apiUrl.search = new URLSearchParams({
      language_code: 'auto',
      mode: 'transcribe',
      stream_type: 'balanced',
    }).toString()
    const socket = new WebSocket(apiUrl)
    socket.binaryType = 'arraybuffer'
    socketRef.current = socket
    socket.addEventListener('message', event => {
      let message
      try {
        message = JSON.parse(event.data)
      } catch {
        return
      }
      if (message.event === 'transcript.partial') setInterim(message.text || '')
      if (message.event === 'transcript.final' && message.text) {
        transcriptRef.current = [transcriptRef.current, message.text].filter(Boolean).join(' ')
        setTranscript(transcriptRef.current)
        setInterim('')
      }
      if (message.event === 'error') {
        if (message.is_fatal) finish('error')
      }
      if (message.event === 'session.end') finish('done')
    })
    socket.addEventListener('close', () => {
      if (socketRef.current === socket) finish('error')
    })
    setTranscript('')
    setInterim('')
    transcriptRef.current = ''
    setStatus('connecting')

    try {
      await new Promise((resolve, reject) => {
        socket.addEventListener('open', resolve, { once: true })
        socket.addEventListener('error', () => reject(new Error('Could not connect to the transcription service.')), { once: true })
        socket.addEventListener('close', () => reject(new Error('The transcription connection closed unexpectedly.')), { once: true })
      })
      if (socket.readyState !== WebSocket.OPEN) {
        throw new Error('The transcription connection closed unexpectedly.')
      }

      const audioContext = new AudioContext()
      audioContextRef.current = audioContext
      const workletUrl = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }))
      try {
        await audioContext.audioWorklet.addModule(workletUrl)
      } finally {
        URL.revokeObjectURL(workletUrl)
      }
      if (socket.readyState !== WebSocket.OPEN) {
        throw new Error('The transcription connection closed unexpectedly.')
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      if (socket.readyState !== WebSocket.OPEN) {
        stream.getTracks().forEach(track => track.stop())
        throw new Error('The transcription connection closed unexpectedly.')
      }
      streamRef.current = stream
      const source = audioContext.createMediaStreamSource(stream)
      const worklet = new AudioWorkletNode(audioContext, 'actora-mic-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
        channelCountMode: 'explicit',
      })
      workletRef.current = worklet
      const resampler = new Resampler(audioContext.sampleRate, 16000)
      worklet.port.onmessage = event => {
        if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount >= 500000) return
        const pcm = resampler.push(event.data)
        if (pcm.length) socket.send(pcm.buffer)
      }
      source.connect(worklet)
      worklet.connect(audioContext.destination)
      setStatus('listening')
    } catch (error) {
      finish('error')
      throw error
    }
  }, [finish])

  const stop = useCallback(() => {
    if (status !== 'listening') return Promise.resolve(transcriptRef.current.trim())
    setStatus('finalizing')
    stopCapture()
    const socket = socketRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      finish('done')
      return Promise.resolve(transcriptRef.current.trim())
    }
    return new Promise(resolve => {
      finishRef.current = resolve
      socket.send(JSON.stringify({ event: 'end' }))
      finishTimerRef.current = window.setTimeout(() => finish('done'), 5000)
    })
  }, [finish, status, stopCapture])

  const cancel = useCallback(() => {
    finish('idle')
  }, [finish])

  useEffect(() => () => {
    if (finishTimerRef.current) window.clearTimeout(finishTimerRef.current)
    if (socketRef.current && socketRef.current.readyState < WebSocket.CLOSING) {
      socketRef.current.close()
    }
    stopCapture()
  }, [stopCapture])

  return { start, stop, cancel, status, transcript, interim }
}
