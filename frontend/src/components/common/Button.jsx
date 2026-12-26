import React from 'react'

export function Button({ children, variant = 'primary', ...props }) {
  const base = 'px-6 py-3 rounded-lg font-medium transition-colors'
  const styles = variant === 'primary'
    ? 'bg-blue-600 text-white hover:bg-blue-700'
    : 'bg-gray-200 text-gray-800 hover:bg-gray-300'
  return <button className={`${base} ${styles}`} {...props}>{children}</button>
}
