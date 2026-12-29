import React, { useState } from 'react'
import { Link } from 'react-router-dom'
export default function SignupPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    localStorage.setItem('actora_user', email)
    window.location.href = '/dashboard'
  }
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
      <form onSubmit={handleSubmit} className="bg-white rounded-xl shadow p-6 w-full max-w-sm">
        <h2 className="text-xl font-bold text-gray-900 mb-4">Sign Up</h2>
        {error && <p className="text-red-600 mb-2">{error}</p>}
        <label className="block mb-1"><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email" required className="w-full border rounded px-3 py-2"/></label>
        <label className="block mb-2"><input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" required className="w-full border rounded px-3 py-2"/></label>
        <button type="submit" className="w-full bg-purple-600 text-white rounded py-2 mt-4">Sign Up</button>
        <p className="text-center text-sm text-gray-500 mt-4">Already have an account? <Link to="/login">Log In</Link></p>
      </form>
    </div>
  )
}
