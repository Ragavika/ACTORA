import React from 'react'

export function StatusIndicator({ connected }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="font-medium">Backend:</span>
      {connected ? (
        <span className="text-green-600">Connected</span>
      ) : (
        <span className="text-red-600">Disconnected</span>
      )}
    </div>
  )
}
