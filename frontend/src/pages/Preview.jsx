import React from 'react'
import { Mic, Send, Sparkles, ListTodo, BarChart3, Search } from 'lucide-react'
export default function Preview() {
  return (
    <div className="bg-white rounded-xl shadow p-6">
      <h2 className="text-lg font-bold text-gray-900 mb-4">See ACTORA in action< /h2>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-gray-50 rounded-lg p-4">
          <div className="flex items-center gap-2 mb-3">
            <Mic className="w-5 h-5 text-gray-500" />
            <span className="font-medium text-gray-900">Voice Input< /span>
          < /div>
          <p className="text-sm text-gray-600">Tap the mic to record a task. Our AI transcribes and creates actions instantly.</p>
          <div className="mt-3 flex items-center gap-2">
            <button className="px-3 py-1 bg-gray-900 text-white rounded text-sm">Record< /button>
            <button className="px-3 py-1 bg-gray-200 text-gray-700 rounded text-sm">Play< /button>
          < /div>
        < /div>
        <div className="bg-gray-50 rounded-lg p-4">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="w-5 h-5 text-purple-600" />
            <span className="font-medium text-gray-900">AI Chat< /span>
          < /div>
          <div className="bg-white rounded-lg p-3 shadow-sm mb-2">
            <div className="flex gap-2 mb-2">
              <div className="flex-1 bg-gray-100 rounded px-2 py-1"><Search className="w-4 h-4 text-gray-400" /> Plan my week< /div>
              <button className="px-2 py-1 bg-purple-600 text-white rounded text-xs">Send< /button>
            < /div>
            <div className="space-y-1">
              <div className="flex gap-2 text-sm">
                <div className="flex-1 bg-gray-100 rounded px-2 py-1">AI: Set reminders for Monday< /div>
                <div className="text-xs text-gray-400">10:02< /div>
              < /div>
              <div className="flex gap-2 text-sm">
                <div className="flex-1 bg-purple-50 rounded px-2 py-1">You: Remind me to buy groceries< /div>
                <div className="text-xs text-gray-400">10:03< /div>
              < /div>
            < /div>
          < /div>
          <p className="text-sm text-gray-600">Natural conversation to create, update, and complete tasks.</p>
        < /div>
        <div className="bg-gray-50 rounded-lg p-4">
          <div className="flex items-center gap-2 mb-3">
            <BarChart3 className="w-5 h-5 text-blue-600" />
            <span className="font-medium text-gray-900">Dashboard< /span>
          < /div>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <ListTodo className="w-4 h-4 text-gray-400" />
              <div className="flex-1">
                <div className="text-sm font-medium text-gray-900">Buy groceries< /div>
                <div className="text-xs text-gray-500">Due tomorrow< /div>
              < /div>
              <span className="text-xs bg-gray-200 text-gray-700 px-2 py-1 rounded">Pending< /span>
            < /div>
            <div className="flex items-center gap-2">
              <ListTodo className="w-4 h-4 text-gray-400" />
              <div className="flex-1">
                <div className="text-sm font-medium text-gray-900">Finish report< /div>
                <div className="text-xs text-gray-500">Due today< /div>
              < /div>
              <span className="text-xs bg-blue-100 text-blue-700 px-2 py-1 rounded">In Progress< /span>
            < /div>
          < /div>
          <p className="text-sm text-gray-600">Track progress, deadlines, and AI-generated insights in one place.</p>
        < /div>
      < /div>
    < /div>
  )
}
