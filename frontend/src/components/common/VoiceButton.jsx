import React from 'react'
import { Mic } from 'lucide-react'
export function VoiceButton({ onPress }) {
  return (
    <button className="px-6 py-3 rounded-lg font-medium bg-purple-600 text-white hover:bg-purple-700 transition-colors" onClick={onPress}>
      <Mic className="w-5 h-5 inline" /> Voice to Action
    </button>
  )
}
