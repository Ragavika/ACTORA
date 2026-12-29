import React from 'react'
import { Link } from 'react-router-dom'
import Preview from './Preview'
export default function LandingPage() {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <div className="bg-purple-900 text-white py-6">
        <div className="max-w-2xl mx-auto text-center">
          <h1 className="text-4xl font-bold">ACTORA</h1>
          <p className="text-lg mt-2">Your AI-powered personal action agent</p>
          <p className="text-gray-300 mt-4">Stop procrastinating. Let your AI agent plan, prioritize, and complete tasks for you.</p>
       </div>
     </div>
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="text-center max-w-2xl">
          <Link to="/signup" className="px-6 py-3 rounded-lg font-medium bg-purple-600 text-white">Sign Up</Link>
          <Link to="/login" className="px-6 py-3 rounded-lg font-medium bg-white text-gray-700 border border-gray-300">Log In</Link>
       </div>
     </div>
      <div className="max-w-2xl mx-auto mt-8">
        <Preview />
     </div>
   </div>
  )
}
