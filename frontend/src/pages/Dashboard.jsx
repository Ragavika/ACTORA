import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import api from '../services/api'
import {
  BarChart3, Bell, CalendarDays, Check, CheckCircle2, Clock,
  ChevronRight, Circle, ListTodo, LogOut, Menu, MessageCircle, Mic, Pencil, Plus, Repeat, Square,
  Search, Send, Sparkles, Trash2, X,
} from 'lucide-react'
import { useLiveTranscription } from '../hooks/useLiveTranscription'

const navItems = [
  { label: 'Tasks', icon: ListTodo },
  { label: 'AI Assistant', icon: Sparkles },
  { label: 'Search', icon: Search },
  { label: 'Progress', icon: BarChart3 },
  { label: 'Timeline', icon: CalendarDays },
]

const taskTabs = ['All', 'Pending', 'In Progress', 'Completed']
const weekdayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function localDateTimeValue(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function App() {
  const [connected, setConnected] = useState(false)
  const [authUser, setAuthUser] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [authError, setAuthError] = useState('')
  const [goal, setGoal] = useState('')
  const [taskDescription, setTaskDescription] = useState('')
  const [deadline, setDeadline] = useState(() => localDateTimeValue(new Date(Date.now() + 60 * 60 * 1000)))
  const [repeatFrequency, setRepeatFrequency] = useState('none')
  const [weeklyDays, setWeeklyDays] = useState([((new Date().getDay() + 6) % 7)])
  const [notificationPermission, setNotificationPermission] = useState(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
  )
  const [notificationMessage, setNotificationMessage] = useState('')
  const [tasks, setTasks] = useState([])
  const [editingTaskId, setEditingTaskId] = useState(null)
  const [taskDraft, setTaskDraft] = useState({ title: '', description: '', priority: 'Medium' })
  const [taskMutationBusy, setTaskMutationBusy] = useState(false)
  const [taskCreationBusy, setTaskCreationBusy] = useState(false)
  const [dataError, setDataError] = useState('')
  const [activeTab, setActiveTab] = useState('All')
  const [assistantMessage, setAssistantMessage] = useState('')
  const [conversations, setConversations] = useState([])
  const [activeConversationId, setActiveConversationId] = useState(null)
  const [activeTaskChat, setActiveTaskChat] = useState(null)
  const [showChatHistory, setShowChatHistory] = useState(false)
  const [conversationBusy, setConversationBusy] = useState(false)
  const [renamingConversationId, setRenamingConversationId] = useState(null)
  const [conversationTitleDraft, setConversationTitleDraft] = useState('')
  const [messages, setMessages] = useState([
    { type: 'ai', text: 'Got it! I’ll do this for you.' },
  ])
  const chatThreadRef = useRef(null)
  const legacyCacheUserId = useRef(null)
  const authUserIdRef = useRef(null)
  const activeConversationIdRef = useRef(null)
  const [isListening, setIsListening] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [activeNav, setActiveNav] = useState('Tasks')
  const [searchQuery, setSearchQuery] = useState('')
  const [voiceStatus, setVoiceStatus] = useState('')
  const location = useLocation()
  const {
    start: startTranscription,
    stop: stopTranscription,
    cancel: cancelTranscription,
    status: transcriptionStatus,
    transcript,
    interim,
  } = useLiveTranscription()

  useEffect(() => {
    if (transcriptionStatus === 'error') setIsListening(false)
  }, [transcriptionStatus])

  useEffect(() => {
    if (!authUser && isListening) {
      cancelTranscription()
      setIsListening(false)
    }
  }, [authUser, cancelTranscription, isListening])

  useEffect(() => {
    api.get('/health')
      .then(() => setConnected(true))
      .catch(() => setConnected(false))
  }, [])

  useEffect(() => {
    let active = true
    api.get('/auth/me')
      .then(response => {
        if (!active) return
        authUserIdRef.current = response.data.data.id
        legacyCacheUserId.current = location.state?.claimedLegacyData
          ? response.data.data.id
          : null
        setAuthUser(response.data.data)
        setAuthError('')
        setAuthReady(true)
      })
      .catch(error => {
        if (!active) return
        if (error.response?.status !== 401) {
          setAuthError(error.response?.data?.detail || 'Could not connect to ACTORA. Check that the backend is running.')
        }
        setAuthReady(true)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!authUser) {
      setTasks([])
      setConversations([])
      setActiveConversationId(null)
      setActiveTaskChat(null)
      activeConversationIdRef.current = null
      setConversationBusy(false)
      setRenamingConversationId(null)
      setConversationTitleDraft('')
      setMessages([])
      return undefined
    }
    let active = true
    setConversationBusy(true)
    const loadPersistentData = async () => {
      try {
        const [taskResponse, conversationsResponse] = await Promise.all([
          api.get('/tasks'),
          api.get('/ai/conversations'),
        ])
        const loadedTasks = taskResponse.data.data
        let loadedConversations = conversationsResponse.data.data
        if (!loadedConversations.length) {
          const newConversationResponse = await api.post('/ai/conversations')
          loadedConversations = [newConversationResponse.data.data]
        }
        const activeConversation = loadedConversations[0]
        const historyResponse = await api.get(
          `/ai/conversations/${activeConversation.id}/messages`
        )
        const history = historyResponse.data.data
        const canClaimLegacyCache = legacyCacheUserId.current === authUser.id
        const cachedTaskData = canClaimLegacyCache ? localStorage.getItem('actora.tasks') : null
        let cachedTasks = []
        try {
          const parsed = JSON.parse(cachedTaskData || '[]')
          cachedTasks = Array.isArray(parsed) ? parsed : []
        } catch {
          localStorage.removeItem('actora.tasks')
        }
        const remainingCachedTasks = Array.isArray(cachedTasks) ? [...cachedTasks] : []
        const mergedTasks = [...loadedTasks]
        const unmatchedDatabaseTasks = [...loadedTasks]

        while (remainingCachedTasks.length) {
          const cachedTask = remainingCachedTasks[0]
          const matchingIndex = unmatchedDatabaseTasks.findIndex(task =>
            task.title === cachedTask.title
            && task.priority === cachedTask.priority
            && task.due === cachedTask.due
            && task.state === cachedTask.state
          )
          if (matchingIndex >= 0) {
            unmatchedDatabaseTasks.splice(matchingIndex, 1)
            remainingCachedTasks.shift()
            if (canClaimLegacyCache) localStorage.setItem('actora.tasks', JSON.stringify(remainingCachedTasks))
            continue
          }
          const response = await api.post('/tasks', cachedTask)
          mergedTasks.push(response.data.data)
          remainingCachedTasks.shift()
          if (canClaimLegacyCache) localStorage.setItem('actora.tasks', JSON.stringify(remainingCachedTasks))
        }

        if (canClaimLegacyCache) {
          localStorage.removeItem('actora.tasks')
          legacyCacheUserId.current = null
        }
        if (active) {
          setTasks(mergedTasks)
          setConversations(loadedConversations)
          setActiveConversationId(activeConversation.id)
          setActiveTaskChat(null)
          activeConversationIdRef.current = activeConversation.id
          setMessages(history.length
            ? history.map(message => ({
              type: message.role === 'assistant' ? 'ai' : 'user',
              text: message.content,
            }))
            : [{ type: 'ai', text: 'How can I help you?' }])
          setDataError('')
        }
      } catch (error) {
        if (!active) return
        if (error.response?.status === 401) {
          authUserIdRef.current = null
          setAuthUser(null)
          setTasks([])
          setConversations([])
          setActiveConversationId(null)
          activeConversationIdRef.current = null
          setMessages([])
          setGoal('')
          setAssistantMessage('')
          setSearchQuery('')
          setActiveNav('Tasks')
          setActiveTab('All')
          setEditingTaskId(null)
          setAiBusy(false)
          setIsListening(false)
          setAuthError('Your session expired. Please sign in again.')
        } else {
          setDataError(error.response?.data?.detail || 'Could not load saved tasks and chat history.')
        }
      } finally {
        if (active) setConversationBusy(false)
      }
    }
    loadPersistentData()
    return () => { active = false }
  }, [authUser])

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout')
      authUserIdRef.current = null
      setAuthUser(null)
      setTasks([])
      setConversations([])
      setActiveConversationId(null)
      activeConversationIdRef.current = null
      setConversationBusy(false)
      setRenamingConversationId(null)
      setConversationTitleDraft('')
      setMessages([])
      setGoal('')
      setAssistantMessage('')
      setSearchQuery('')
      setActiveNav('Tasks')
      setActiveTab('All')
      setAiBusy(false)
      setIsListening(false)
      setVoiceStatus('')
      setDataError('')
      setAuthError('')
    } catch (error) {
      setDataError(error.response?.data?.detail || 'Could not sign out. Please try again.')
    }
  }

  useLayoutEffect(() => {
    const thread = chatThreadRef.current
    if (thread) thread.scrollTop = thread.scrollHeight
  }, [messages, aiBusy])

  useEffect(() => {
    if (!authUser) return undefined
    let active = true
    const refreshTasks = async () => {
      try {
        const response = await api.get('/tasks')
        if (active && authUserIdRef.current === authUser.id) setTasks(response.data.data)
      } catch (error) {
        if (active && authUserIdRef.current === authUser.id) {
          setDataError(error.response?.data?.detail || 'Could not refresh scheduled tasks.')
        }
      }
    }
    const interval = window.setInterval(refreshTasks, 30_000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [authUser])

  useEffect(() => {
    if (!authUser || notificationPermission !== 'granted' || typeof Notification === 'undefined') {
      return undefined
    }
    const notifiedKey = `actora.notifications.${authUser.id}`
    const checkDeadlines = () => {
      const now = Date.now()
      let notified = new Set()
      try {
        const saved = JSON.parse(localStorage.getItem(notifiedKey) || '[]')
        if (Array.isArray(saved)) notified = new Set(saved)
      } catch {
        localStorage.removeItem(notifiedKey)
      }
      let changed = false
      tasks.forEach(task => {
        if (!task.due_at || task.state === 'done') return
        const dueAt = new Date(task.due_at).getTime()
        const notificationId = `${task.id}:${task.due_at}`
        const timeUntilDeadline = dueAt - now
        if (
          timeUntilDeadline <= 0
          || timeUntilDeadline > 5 * 60_000
          || notified.has(notificationId)
        ) return
        new Notification(task.title, { body: 'Your deadline is in about 5 minutes.', tag: notificationId })
        notified.add(notificationId)
        changed = true
      })
      if (changed) localStorage.setItem(notifiedKey, JSON.stringify([...notified]))
    }
    checkDeadlines()
    const interval = window.setInterval(checkDeadlines, 30_000)
    return () => window.clearInterval(interval)
  }, [authUser, notificationPermission, tasks])

  const updateConversation = (conversation) => {
    if (!activeConversationIdRef.current) {
      activeConversationIdRef.current = conversation.id
      setActiveConversationId(conversation.id)
      setActiveTaskChat(null)
    }
    setConversations(current => [
      conversation,
      ...current.filter(item => item.id !== conversation.id),
    ])
  }

  const handleNewChat = async () => {
    if (conversationBusy || aiBusy) return
    const userId = authUser.id
    setConversationBusy(true)
    try {
      const response = await api.post('/ai/conversations')
      if (authUserIdRef.current !== userId) return
      const conversation = response.data.data
      updateConversation(conversation)
      activeConversationIdRef.current = conversation.id
      setActiveConversationId(conversation.id)
      setActiveTaskChat(null)
      setMessages([{ type: 'ai', text: 'How can I help you?' }])
      setAssistantMessage('')
      setDataError('')
    } catch (error) {
      if (authUserIdRef.current !== userId) return
      setDataError(error.response?.data?.detail || 'Could not start a new chat.')
    } finally {
      if (authUserIdRef.current === userId) setConversationBusy(false)
    }
  }

  const handleOpenConversation = async (conversationId) => {
    if (conversationId === activeConversationIdRef.current || conversationBusy || aiBusy) return
    const userId = authUser.id
    setConversationBusy(true)
    try {
      const response = await api.get(`/ai/conversations/${conversationId}/messages`)
      if (authUserIdRef.current !== userId) return
      activeConversationIdRef.current = conversationId
      setActiveConversationId(conversationId)
      setActiveTaskChat(null)
      setMessages(response.data.data.length
        ? response.data.data.map(message => ({
          type: message.role === 'assistant' ? 'ai' : 'user',
          text: message.content,
        }))
        : [{ type: 'ai', text: 'How can I help you?' }])
      setAssistantMessage('')
      setDataError('')
    } catch (error) {
      if (authUserIdRef.current !== userId) return
      setDataError(error.response?.data?.detail || 'Could not open this chat.')
    } finally {
      if (authUserIdRef.current === userId) setConversationBusy(false)
    }
  }

  const handleOpenTaskAssistant = async (task) => {
    if (conversationBusy || aiBusy) return
    const userId = authUser.id
    setConversationBusy(true)
    setActiveNav('AI Assistant')
    try {
      const response = await api.post(`/tasks/${task.id}/assistant/open`)
      if (authUserIdRef.current !== userId) return
      const { conversation, messages: taskMessages } = response.data.data
      activeConversationIdRef.current = conversation.id
      setActiveConversationId(conversation.id)
      setActiveTaskChat({ ...task, conversationId: conversation.id })
      setMessages(taskMessages.map(message => ({
        type: message.role === 'assistant' ? 'ai' : 'user',
        text: message.content,
      })))
      setAssistantMessage('')
      setDataError('')
    } catch (error) {
      if (authUserIdRef.current !== userId) return
      setDataError(error.response?.data?.detail || 'Could not open this task assistant.')
    } finally {
      if (authUserIdRef.current === userId) setConversationBusy(false)
    }
  }

  const beginRenameConversation = (conversation) => {
    setRenamingConversationId(conversation.id)
    setConversationTitleDraft(conversation.title)
  }

  const handleRenameConversation = async (event, conversationId) => {
    event.preventDefault()
    const title = conversationTitleDraft.trim()
    if (!title) {
      setDataError('Chat title cannot be empty.')
      return
    }
    const userId = authUser.id
    try {
      const response = await api.patch(`/ai/conversations/${conversationId}`, { title })
      if (authUserIdRef.current !== userId) return
      updateConversation(response.data.data)
      setRenamingConversationId(null)
      setConversationTitleDraft('')
      setDataError('')
    } catch (error) {
      if (authUserIdRef.current !== userId) return
      setDataError(error.response?.data?.detail || 'Could not rename this chat.')
    }
  }

  const handleDeleteConversation = async (conversationId) => {
    if (!window.confirm('Delete this chat and its messages? This cannot be undone.')) return
    const userId = authUser.id
    setConversationBusy(true)
    let conversationDeleted = false
    try {
      await api.delete(`/ai/conversations/${conversationId}`)
      if (authUserIdRef.current !== userId) return
      conversationDeleted = true
      const remaining = conversations.filter(item => item.id !== conversationId)
      setConversations(remaining)
      setRenamingConversationId(null)
      setAssistantMessage('')
      if (activeConversationIdRef.current === conversationId) {
        activeConversationIdRef.current = null
        setActiveConversationId(null)
        setMessages([{ type: 'ai', text: 'How can I help you?' }])
        if (remaining.length) {
          const nextConversation = remaining[0]
          const response = await api.get(`/ai/conversations/${nextConversation.id}/messages`)
          if (authUserIdRef.current !== userId) return
          activeConversationIdRef.current = nextConversation.id
          setActiveConversationId(nextConversation.id)
          setMessages(response.data.data.length
            ? response.data.data.map(message => ({
              type: message.role === 'assistant' ? 'ai' : 'user',
              text: message.content,
            }))
            : [{ type: 'ai', text: 'How can I help you?' }])
        } else {
          const response = await api.post('/ai/conversations')
          if (authUserIdRef.current !== userId) return
          const newConversation = response.data.data
          remaining.push(newConversation)
          activeConversationIdRef.current = newConversation.id
          setActiveConversationId(newConversation.id)
          setMessages([{ type: 'ai', text: 'How can I help you?' }])
        }
      }
      setDataError('')
    } catch (error) {
      if (authUserIdRef.current !== userId) return
      setDataError(error.response?.data?.detail || (
        conversationDeleted
          ? 'Chat deleted, but could not open another chat.'
          : 'Could not delete this chat.'
      ))
    } finally {
      if (authUserIdRef.current === userId) setConversationBusy(false)
    }
  }

  const handleDescribe = async () => {
    if (!goal.trim() || taskCreationBusy) return
    const userId = authUser.id
    const prompt = goal.trim()
    const dueAt = new Date(deadline)
    if (!deadline || Number.isNaN(dueAt.getTime())) {
      setDataError('Choose a valid deadline date and time.')
      return
    }
    setTaskCreationBusy(true)
    try {
      let taskResponse
      try {
        const taskPayload = {
          title: prompt,
          description: taskDescription.trim(),
          priority: 'Medium',
          due: 'Scheduled',
          due_at: dueAt.toISOString(),
        }
        if (repeatFrequency === 'none') {
          taskResponse = await api.post('/tasks', taskPayload)
        } else {
          const scheduleResponse = await api.post('/tasks/recurring', {
            ...taskPayload,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
            frequency: repeatFrequency,
            weekdays: repeatFrequency === 'weekly' ? weeklyDays : [],
          })
          taskResponse = { data: { data: scheduleResponse.data.data.task } }
        }
      } catch (error) {
        if (authUserIdRef.current !== userId) return
        const errorMessage = error.response?.data?.detail || 'Could not save the task.'
        setDataError(errorMessage)
        return
      }

      if (authUserIdRef.current !== userId) return
      setTasks(current => [...current, taskResponse.data.data])
      setGoal('')
      setTaskDescription('')
      setDataError('')
    } finally {
      setTaskCreationBusy(false)
    }
  }

  const handleSend = async () => {
    if (!assistantMessage.trim() || aiBusy || conversationBusy || !activeConversationIdRef.current) return
    const userId = authUser.id
    const conversationId = activeConversationIdRef.current
    const taskChat = activeTaskChat?.conversationId === conversationId ? activeTaskChat : null
    const prompt = assistantMessage.trim()
    setMessages(current => [...current, { type: 'user', text: prompt }])
    setAssistantMessage('')
    setAiBusy(true)
    try {
      const res = await api.post('/ai/chat', {
        prompt,
        conversation_id: conversationId,
      })
      if (authUserIdRef.current !== userId) return
      if (res.data?.conversation && !taskChat) updateConversation(res.data.conversation)
      if (taskChat && res.data?.task_state) {
        setTasks(current => current.map(task =>
          task.id === taskChat.id ? { ...task, state: res.data.task_state } : task
        ))
        setActiveTaskChat(current => current
          ? { ...current, state: res.data.task_state }
          : current)
      }
      const body = res.data?.data
      const text = body?.choices?.[0]?.message?.content
        || body?.message
        || 'I’ll help with that. Your task has been added to my plan.'
      if (authUserIdRef.current !== userId) return
      setMessages(current => [...current, { type: 'ai', text }])
    } catch (error) {
      if (authUserIdRef.current !== userId) return
      setMessages(current => [...current, {
        type: 'ai',
        text: error.response?.data?.detail || 'Could not save the message or get an AI response.',
      }])
    } finally {
      if (authUserIdRef.current === userId) setAiBusy(false)
    }
  }

  const handleVoice = async () => {
    if (isListening) {
      setVoiceStatus('Finishing transcription...')
      try {
        const finalTranscript = await stopTranscription()
        if (finalTranscript) {
          setGoal(finalTranscript)
          setVoiceStatus('Transcript ready. Review it, then add your task.')
        } else {
          setVoiceStatus('No speech was detected. Try again.')
        }
      } catch (error) {
        setVoiceStatus(error.message || 'Could not finish transcription.')
      } finally {
        setIsListening(false)
      }
      return
    }

    setIsListening(true)
    setVoiceStatus('Connecting to live transcription...')
    try {
      await startTranscription()
      setVoiceStatus('Listening... Speak, then tap stop.')
    } catch (error) {
      setIsListening(false)
      setVoiceStatus(error.message || 'Could not start live transcription.')
    }
  }

  const handleNavigation = (label) => {
    setActiveNav(label)
  }

  const handleStopRecurrence = async (recurrenceId) => {
    try {
      await api.post(`/tasks/recurring/${recurrenceId}/stop`)
      setTasks(current => current.map(task =>
        task.recurrence_id === recurrenceId ? { ...task, recurrence_active: false } : task
      ))
      setDataError('')
    } catch (error) {
      setDataError(error.response?.data?.detail || 'Could not stop this recurring task.')
    }
  }

  const beginEditTask = (task) => {
    setEditingTaskId(task.id)
    setTaskDraft({
      title: task.title,
      description: task.description || '',
      priority: task.priority,
    })
    setDataError('')
  }

  const updateTaskDraft = (field, value) => {
    setTaskDraft(current => ({ ...current, [field]: value }))
  }

  const cancelEditTask = () => {
    setEditingTaskId(null)
    setTaskDraft({ title: '', description: '', priority: 'Medium' })
  }

  const saveTask = async (taskId) => {
    const title = taskDraft.title.trim()
    if (!title) {
      setDataError('A task needs a title.')
      return
    }

    const userId = authUser.id
    setTaskMutationBusy(true)
    try {
      const response = await api.patch(`/tasks/${taskId}`, {
        title,
        description: taskDraft.description.trim(),
        priority: taskDraft.priority,
      })
      if (authUserIdRef.current !== userId) return
      setTasks(current => current.map(task =>
        task.id === taskId ? response.data.data : task
      ))
      if (activeTaskChat?.id === taskId) {
        setActiveTaskChat(current => current
          ? { ...current, ...response.data.data, conversationId: current.conversationId }
          : current)
      }
      cancelEditTask()
      setDataError('')
    } catch (error) {
      if (authUserIdRef.current !== userId) return
      setDataError(error.response?.data?.detail || 'Could not update this task.')
    } finally {
      setTaskMutationBusy(false)
    }
  }

  const deleteTask = async (task) => {
    if (!window.confirm(`Delete "${task.title}"? This cannot be undone.`)) return

    const userId = authUser.id
    setTaskMutationBusy(true)
    try {
      await api.delete(`/tasks/${task.id}`)
      if (authUserIdRef.current !== userId) return
      setTasks(current => current.filter(item => item.id !== task.id))
      if (editingTaskId === task.id) cancelEditTask()
      if (activeTaskChat?.id === task.id) {
        setActiveTaskChat(null)
        activeConversationIdRef.current = null
        setActiveConversationId(null)
        setMessages([{ type: 'ai', text: 'This task and its progress chat were deleted.' }])
      }
      setDataError('')
    } catch (error) {
      if (authUserIdRef.current !== userId) return
      setDataError(error.response?.data?.detail || 'Could not delete this task.')
    } finally {
      setTaskMutationBusy(false)
    }
  }

  const handleEnableNotifications = async () => {
    if (typeof Notification === 'undefined') {
      setNotificationPermission('unsupported')
      setNotificationMessage('This browser does not support notifications.')
      return
    }
    const permission = await Notification.requestPermission()
    setNotificationPermission(permission)
    setNotificationMessage(
      permission === 'granted'
        ? 'Browser reminders are enabled while ACTORA is open.'
        : 'Notifications are blocked. You can change this in your browser settings.'
    )
  }

  const toggleTask = (task) => {
    const userId = authUser.id
    const state = task.state === 'done' ? 'pending' : 'done'
    api.patch(`/tasks/${task.id}`, { state })
      .then(response => {
        if (authUserIdRef.current !== userId) return
        setTasks(current => current.map(item =>
          item.id === task.id ? response.data.data : item
        ))
        if (activeTaskChat?.id === task.id) {
          setActiveTaskChat(current => current ? { ...current, state } : current)
        }
        setDataError('')
      })
      .catch(error => {
        if (authUserIdRef.current !== userId) return
        setDataError(error.response?.data?.detail || 'Could not update this task.')
      })
  }

  const visibleTasks = tasks.filter(task => {
    if (activeTab === 'Pending') return task.state === 'pending'
    if (activeTab === 'In Progress') return task.state === 'in_progress'
    if (activeTab === 'Completed') return task.state === 'done'
    return true
  })

  const completedCount = tasks.filter(task => task.state === 'done').length
  const progress = tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0
  const searchedTasks = tasks.filter(task =>
    task.title.toLowerCase().includes(searchQuery.trim().toLowerCase())
  )
  const timelineGroups = tasks.reduce((groups, task) => {
    const taskDate = task.due_at ? new Date(task.due_at) : null
    const key = taskDate
      ? `${taskDate.getFullYear()}-${taskDate.getMonth()}-${taskDate.getDate()}`
      : 'no-deadline'
    if (!groups.has(key)) groups.set(key, { date: taskDate, tasks: [] })
    groups.get(key).tasks.push(task)
    return groups
  }, new Map())
  const orderedTimelineGroups = [...timelineGroups.values()].sort((first, second) => {
    if (!first.date) return 1
    if (!second.date) return -1
    return first.date.getTime() - second.date.getTime()
  })
  const activeConversation = conversations.find(
    conversation => conversation.id === activeConversationId
  )

  if (!authReady) {
    return <main className="auth-loading"><span className="brand-mark">A</span><p>Checking your session...</p></main>
  }

  if (!authUser) {
    return <Navigate to="/login" replace state={{ message: authError || undefined }} />
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-title">
          <span className="brand-mark">A</span>
          <div><strong>actora</strong><small>MAKE IT HAPPEN</small></div>
        </div>
        <div className="topbar-right">
          <span className={`online-dot ${connected ? 'connected' : ''}`} />
          <span className="connection-label">{connected ? 'All systems ready' : 'Offline'}</span>
          <span className="account-email">{authUser.email}</span>
          <div className="profile-bubble" aria-label="Your profile">{authUser.email[0].toUpperCase()}</div>
          <button className="logout-button" onClick={handleLogout}><LogOut size={15} /><span>Log out</span></button>
        </div>
      </header>

      <section className="dashboard">
        <aside className="sidebar">
          <div className="nav-label">WORKSPACE</div>
          <nav>
            {navItems.map(({ label, icon: Icon }) => (
              <button
                className={`nav-item ${activeNav === label ? 'active' : ''}`}
                onClick={() => handleNavigation(label)}
                key={label}
                aria-current={activeNav === label ? 'page' : undefined}
              >
                <Icon size={18} strokeWidth={2.4} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <div className="champion-card">
            <span className="champion-spark">✦</span>
            <strong>Small steps.</strong>
            <span>Big momentum.</span>
          </div>
        </aside>

        <div className="workspace">
          {dataError && <div className="data-error" role="alert">{dataError}</div>}

          {activeNav === 'Tasks' && (
            <section className="page-content">
              <PageHeading eyebrow="YOUR DAY, YOUR WAY" title="My tasks" description="A little progress adds up. What would you like to get done?" />
              <div className="task-composer">
                <div className="task-title-row">
                  <div className="composer-icon"><Plus size={20} /></div>
                  <input
                    value={goal}
                    onChange={event => setGoal(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        handleDescribe()
                      }
                    }}
                    placeholder="Add something to your list..."
                    aria-label="New task"
                  />
                  <button
                    className={`mic-button${isListening ? ' recording' : ''}`}
                    aria-label={isListening ? 'Stop voice transcription' : 'Transcribe task by voice'}
                    onClick={handleVoice}
                    disabled={transcriptionStatus === 'connecting' || transcriptionStatus === 'finalizing'}
                  >
                    {isListening ? <Square size={16} /> : <Mic size={19} />}
                  </button>
                </div>
                <textarea
                  className="task-description-input"
                  value={taskDescription}
                  onChange={event => setTaskDescription(event.target.value)}
                  maxLength={4000}
                  placeholder="Add details, a routine, or the time you plan to spend..."
                  aria-label="Task description"
                  rows={2}
                />
                {(transcript || interim) && (
                  <div className="live-transcript" aria-live="polite">
                    {transcript}<span className="live-transcript-interim">{interim}</span>
                  </div>
                )}
                <div className="task-schedule-row">
                  <label className="schedule-field deadline-field">
                    <span><Clock size={14} /> Deadline · {Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local time'}</span>
                    <input
                      type="datetime-local"
                      value={deadline}
                      onChange={event => setDeadline(event.target.value)}
                      aria-label="Task deadline"
                      required
                    />
                  </label>
                  <label className="schedule-field repeat-field">
                    <span><Repeat size={14} /> Repeat</span>
                    <select value={repeatFrequency} onChange={event => setRepeatFrequency(event.target.value)} aria-label="Repeat schedule">
                      <option value="none">Does not repeat</option>
                      <option value="daily">Every day</option>
                      <option value="weekdays">Every weekday</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                    </select>
                  </label>
                </div>
                {repeatFrequency === 'weekly' && (
                  <div className="weekday-picker" aria-label="Repeat on weekdays">
                    <span>Repeat on</span>
                    {weekdayLabels.map((label, day) => (
                      <button
                        className={weeklyDays.includes(day) ? 'selected' : ''}
                        type="button"
                        key={label}
                        aria-pressed={weeklyDays.includes(day)}
                        onClick={() => setWeeklyDays(current => current.includes(day)
                          ? current.filter(value => value !== day)
                          : [...current, day].sort((first, second) => first - second))}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {repeatFrequency !== 'none' && (
                  <div className="repeat-note">
                    <Repeat size={14} /> New occurrences are added on schedule until you stop repeating.
                  </div>
                )}
                <button
                  className="primary-button task-add-button"
                  onClick={handleDescribe}
                  disabled={!goal.trim() || !deadline || taskCreationBusy || (repeatFrequency === 'weekly' && weeklyDays.length === 0)}
                >
                  <Plus size={16} /><span>Add task</span>
                </button>
              </div>
              {voiceStatus && (
                <div className="voice-result">
                  <div className="voice-status">{voiceStatus}</div>
                </div>
              )}
              <section className="panel tasks-panel">
                <div className="panel-heading">
                  <div><CheckCircle2 size={19} /><strong>All the things</strong></div>
                  <span className="task-total">{tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}</span>
                </div>
                <div className="task-tabs" role="tablist" aria-label="Filter tasks">
                  {taskTabs.map(label => {
                    const count = label === 'All'
                      ? tasks.length
                      : label === 'Completed'
                        ? completedCount
                        : label === 'Pending'
                          ? tasks.filter(task => task.state === 'pending').length
                          : tasks.filter(task => task.state === 'in_progress').length
                    return (
                      <button
                        className={activeTab === label ? 'active' : ''}
                        onClick={() => setActiveTab(label)}
                        key={label}
                        role="tab"
                        aria-selected={activeTab === label}
                      >
                        {label}<span>{count}</span>
                      </button>
                    )
                  })}
                </div>
                <TaskList
                  tasks={visibleTasks}
                  onToggle={toggleTask}
                  onStopRecurrence={handleStopRecurrence}
                  editingTaskId={editingTaskId}
                  taskDraft={taskDraft}
                  taskMutationBusy={taskMutationBusy}
                  onBeginEdit={beginEditTask}
                  onDraftChange={updateTaskDraft}
                  onSaveEdit={saveTask}
                  onCancelEdit={cancelEditTask}
                  onDelete={deleteTask}
                  onOpenAssistant={handleOpenTaskAssistant}
                  emptyMessage={activeTab === 'All' ? 'Nothing on your list yet. Add your first task above.' : `No ${activeTab.toLowerCase()} tasks yet.`}
                />
              </section>
              <div className="page-footnote"><Sparkles size={15} /> One task at a time. You’ve got this.</div>
            </section>
          )}

          {activeNav === 'AI Assistant' && (
            <section className="page-content assistant-page">
              <PageHeading eyebrow="YOUR THOUGHT PARTNER" title="AI assistant" description="Talk through your goals, get unstuck, or turn an idea into a plan." />
              <div className={`assistant-layout ${showChatHistory ? 'with-history' : 'without-history'}`}>
                <aside
                  className="panel conversation-sidebar"
                  id="assistant-chat-history"
                  aria-label="Saved chats"
                >
                  <div className="conversation-sidebar-heading">
                    <strong>Your chats</strong>
                    <button
                      className="conversation-new-button"
                      onClick={handleNewChat}
                      disabled={conversationBusy || aiBusy}
                    >
                      <Plus size={15} /> New chat
                    </button>
                  </div>
                  <div className="conversation-list" aria-busy={conversationBusy}>
                    {conversations.length ? conversations.map(conversation => (
                      <div
                        className={`conversation-row ${conversation.id === activeConversationId ? 'active' : ''}`}
                        key={conversation.id}
                      >
                        {renamingConversationId === conversation.id ? (
                          <form
                            className="conversation-rename-form"
                            onSubmit={event => handleRenameConversation(event, conversation.id)}
                          >
                            <input
                              value={conversationTitleDraft}
                              onChange={event => setConversationTitleDraft(event.target.value)}
                              maxLength={120}
                              aria-label="Chat title"
                              autoFocus
                            />
                            <button type="submit" aria-label="Save chat title"><Check size={14} /></button>
                            <button
                              type="button"
                              aria-label="Cancel renaming chat"
                              onClick={() => {
                                setRenamingConversationId(null)
                                setConversationTitleDraft('')
                              }}
                            >
                              <X size={14} />
                            </button>
                          </form>
                        ) : (
                          <>
                            <button
                              className="conversation-select"
                              onClick={() => handleOpenConversation(conversation.id)}
                              disabled={conversationBusy || aiBusy}
                              aria-current={conversation.id === activeConversationId ? 'page' : undefined}
                            >
                              <span>{conversation.title}</span>
                            </button>
                            <div className="conversation-actions">
                              <button
                                onClick={() => beginRenameConversation(conversation)}
                                disabled={conversationBusy || aiBusy}
                                aria-label={`Rename ${conversation.title}`}
                                title="Rename chat"
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                onClick={() => handleDeleteConversation(conversation.id)}
                                disabled={conversationBusy || aiBusy}
                                aria-label={`Delete ${conversation.title}`}
                                title="Delete chat"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    )) : (
                      <div className="conversation-empty">Your saved chats will appear here.</div>
                    )}
                  </div>
                </aside>
                <section className="panel assistant-panel">
                  <div className="panel-heading assistant-heading">
                    <div>
                      <button
                        className="assistant-history-toggle"
                        type="button"
                        onClick={() => setShowChatHistory(current => !current)}
                        aria-expanded={showChatHistory}
                        aria-controls="assistant-chat-history"
                        aria-label={showChatHistory ? 'Hide chat history' : 'Show chat history'}
                        title={showChatHistory ? 'Hide chat history' : 'Show chat history'}
                      >
                        {showChatHistory ? <X size={18} /> : <Menu size={18} />}
                      </button>
                      <span className="assistant-avatar"><Sparkles size={17} /></span>
                      <span>
                        <strong>{activeTaskChat?.conversationId === activeConversationId
                          ? `Progress: ${activeTaskChat.title}`
                          : activeConversation?.title || 'Actora assistant'}</strong>
                        <small>{conversationBusy
                          ? 'Loading chat...'
                          : activeTaskChat?.conversationId === activeConversationId
                            ? 'Task progress chat'
                            : 'Here to help you make progress'}</small>
                      </span>
                    </div>
                  </div>
                  <div className="assistant-content">
                    <div className="chat-copy" ref={chatThreadRef} aria-live="polite">
                      {messages.map((message, index) => (
                        <div className={`chat-message ${message.type}`} key={`${activeConversationId}-${index}`}>
                          {message.type === 'ai' && <span className="message-avatar"><Sparkles size={14} /></span>}
                          <div className="chat-bubble">{message.text}</div>
                        </div>
                      ))}
                      {aiBusy && <div className="chat-message ai"><span className="message-avatar"><Sparkles size={14} /></span><div className="chat-bubble thinking">Thinking...</div></div>}
                    </div>
                    <div className="chat-input">
                      <input
                        value={assistantMessage}
                        onChange={event => setAssistantMessage(event.target.value)}
                        onKeyDown={event => event.key === 'Enter' && handleSend()}
                        placeholder="Message your assistant..."
                        aria-label="Message your assistant"
                        disabled={conversationBusy || !activeConversationId || activeTaskChat?.state === 'done'}
                      />
                      <button onClick={handleSend} aria-label="Send message" disabled={!assistantMessage.trim() || aiBusy || conversationBusy || !activeConversationId || activeTaskChat?.state === 'done'}><Send size={17} /></button>
                    </div>
                  </div>
                </section>
              </div>
              <div className="suggestion-row">
                <span>Try asking</span>
                {['Help me prioritize today', 'Break a task into steps'].map(suggestion => (
                  <button key={suggestion} onClick={() => setAssistantMessage(suggestion)}>{suggestion}<ChevronRight size={14} /></button>
                ))}
              </div>
            </section>
          )}

          {activeNav === 'Search' && (
            <section className="page-content">
              <PageHeading eyebrow="FIND YOUR FOCUS" title="Search tasks" description="Look up anything you’ve added to your task list." />
              <label className="search-box">
                <Search size={20} />
                <input
                  value={searchQuery}
                  onChange={event => setSearchQuery(event.target.value)}
                  placeholder="Search your tasks..."
                  aria-label="Search tasks"
                />
                {searchQuery && <button onClick={() => setSearchQuery('')} aria-label="Clear search"><span>×</span></button>}
              </label>
              <section className="panel search-results">
                <div className="panel-heading">
                  <div><Search size={18} /><strong>{searchQuery ? 'Search results' : 'Your tasks'}</strong></div>
                  <span className="task-total">{searchedTasks.length} found</span>
                </div>
                <TaskList
                  tasks={searchedTasks}
                  onToggle={toggleTask}
                  onStopRecurrence={handleStopRecurrence}
                  editingTaskId={editingTaskId}
                  taskDraft={taskDraft}
                  taskMutationBusy={taskMutationBusy}
                  onBeginEdit={beginEditTask}
                  onDraftChange={updateTaskDraft}
                  onSaveEdit={saveTask}
                  onCancelEdit={cancelEditTask}
                  onDelete={deleteTask}
                  onOpenAssistant={handleOpenTaskAssistant}
                  emptyMessage={searchQuery ? `No tasks match “${searchQuery}”. Try another search.` : 'Your tasks will show up here.'}
                />
              </section>
            </section>
          )}

          {activeNav === 'Progress' && (
            <section className="page-content">
              <PageHeading eyebrow="LOOK HOW FAR YOU’VE COME" title="Your progress" description="Every checked-off task is a win. Keep your momentum going." />
              <div className="stats-grid">
                <article className="stat-card stat-yellow"><span>Total tasks</span><strong>{tasks.length}</strong><small>Things you’ve taken on</small><ListTodo size={25} /></article>
                <article className="stat-card stat-pink"><span>Completed</span><strong>{completedCount}</strong><small>Wins worth celebrating</small><CheckCircle2 size={25} /></article>
                <article className="stat-card stat-blue"><span>Remaining</span><strong>{tasks.length - completedCount}</strong><small>Not completed yet</small><Circle size={25} /></article>
              </div>
              <section className="panel progress-panel">
                <div className="panel-heading"><div><BarChart3 size={19} /><strong>Task completion</strong></div><span className="task-total">All time</span></div>
                <div className="progress-content">
                  <div className="progress-ring" style={{ '--progress': `${progress * 3.6}deg` }}><span>{progress}%</span></div>
                  <div className="progress-stats">
                    <strong>{completedCount} of {tasks.length} tasks complete</strong>
                    <p>{tasks.length ? progress === 100 ? 'Everything is checked off. Amazing work!' : 'Keep going — every step counts.' : 'Add a task to start your progress.'}</p>
                    <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
                  </div>
                </div>
              </section>
              <section className="panel recent-panel">
                <div className="panel-heading"><div><CheckCircle2 size={19} /><strong>Completed tasks</strong></div><span className="task-total">{completedCount} done</span></div>
                <TaskList
                  tasks={tasks.filter(task => task.state === 'done')}
                  onToggle={toggleTask}
                  onStopRecurrence={handleStopRecurrence}
                  editingTaskId={editingTaskId}
                  taskDraft={taskDraft}
                  taskMutationBusy={taskMutationBusy}
                  onBeginEdit={beginEditTask}
                  onDraftChange={updateTaskDraft}
                  onSaveEdit={saveTask}
                  onCancelEdit={cancelEditTask}
                  onDelete={deleteTask}
                  onOpenAssistant={handleOpenTaskAssistant}
                  emptyMessage="Your completed tasks will appear here."
                />
              </section>
            </section>
          )}

          {activeNav === 'Timeline' && (
            <section className="page-content timeline-page">
              <PageHeading eyebrow="WHAT’S COMING UP" title="Task timeline" description="See what’s due next and how your recurring schedule is shaping up." />
              <section className="timeline-reminders">
                <div className="reminder-icon"><Bell size={19} /></div>
                <div className="reminder-copy">
                  <strong>Browser reminders</strong>
                  <span>
                    {notificationPermission === 'granted'
                      ? 'You’ll get a reminder about 5 minutes before a deadline while ACTORA is open.'
                      : notificationPermission === 'denied'
                        ? 'Notifications are blocked in your browser settings.'
                        : notificationPermission === 'unsupported'
                          ? 'This browser does not support notifications.'
                          : 'Turn on notifications to get a reminder 5 minutes before a task is due.'}
                  </span>
                  {notificationMessage && <small>{notificationMessage}</small>}
                </div>
                {notificationPermission === 'granted'
                  ? <span className="reminder-enabled"><Check size={14} /> Enabled</span>
                  : notificationPermission === 'default'
                    ? <button className="reminder-enable" onClick={handleEnableNotifications}>Enable</button>
                    : null}
              </section>
              <div className="timeline-list">
                {orderedTimelineGroups.length === 0 ? (
                  <section className="panel"><div className="task-empty">Add a task with a deadline to start your timeline.</div></section>
                ) : (
                  orderedTimelineGroups.map(group => (
                    <section className="panel timeline-group" key={group.date ? group.date.toDateString() : 'no-deadline'}>
                      <div className="timeline-date">
                        <span className="timeline-date-dot" />
                        <h2>{group.date ? formatTimelineDate(group.date) : 'No exact deadline'}</h2>
                        <span>{group.tasks.length} {group.tasks.length === 1 ? 'task' : 'tasks'}</span>
                      </div>
                      <TaskList
                        tasks={group.tasks}
                        onToggle={toggleTask}
                        onStopRecurrence={handleStopRecurrence}
                        editingTaskId={editingTaskId}
                        taskDraft={taskDraft}
                        taskMutationBusy={taskMutationBusy}
                        onBeginEdit={beginEditTask}
                        onDraftChange={updateTaskDraft}
                        onSaveEdit={saveTask}
                        onCancelEdit={cancelEditTask}
                        onDelete={deleteTask}
                        onOpenAssistant={handleOpenTaskAssistant}
                        emptyMessage="No tasks scheduled."
                      />
                    </section>
                  ))
                )}
              </div>
            </section>
          )}
        </div>
      </section>
      {isListening && <div className="listening-toast"><Mic size={16} /> Listening...</div>}
    </main>
  )
}

function formatTaskDeadline(task) {
  if (!task.due_at) return task.due || 'No deadline'
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(task.due_at))
}

function formatTimelineDate(date) {
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return 'Today'
  const tomorrow = new Date(today)
  tomorrow.setDate(today.getDate() + 1)
  if (date.toDateString() === tomorrow.toDateString()) return 'Tomorrow'
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date)
}

function PageHeading({ eyebrow, title, description }) {
  return (
    <header className="page-heading">
      <span>{eyebrow}</span>
      <h1>{title}</h1>
      <p>{description}</p>
    </header>
  )
}

function TaskList({
  tasks,
  onToggle,
  onStopRecurrence,
  editingTaskId,
  taskDraft,
  taskMutationBusy,
  onBeginEdit,
  onDraftChange,
  onSaveEdit,
  onCancelEdit,
  onDelete,
  onOpenAssistant,
  emptyMessage,
}) {
  if (!tasks.length) return <div className="task-empty">{emptyMessage}</div>
  return (
    <div className="task-list">
      {tasks.map(task => (
        <div className={`task-row ${task.state === 'done' ? 'completed' : ''}`} key={task.id}>
          {editingTaskId === task.id ? (
            <form
              className="task-edit-form"
              onSubmit={event => {
                event.preventDefault()
                onSaveEdit(task.id)
              }}
            >
              <input
                autoFocus
                aria-label="Task title"
                maxLength={500}
                value={taskDraft.title}
                onChange={event => onDraftChange('title', event.target.value)}
                required
              />
              <textarea
                aria-label="Task description"
                maxLength={4000}
                value={taskDraft.description}
                onChange={event => onDraftChange('description', event.target.value)}
                placeholder="Description, routine, or target time..."
                rows={2}
              />
              <select
                aria-label="Task priority"
                value={taskDraft.priority}
                onChange={event => onDraftChange('priority', event.target.value)}
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
              <div className="task-edit-actions">
                <button className="task-save-button" type="submit" disabled={taskMutationBusy}>
                  <Check size={13} /> Save
                </button>
                <button
                  className="task-cancel-button"
                  type="button"
                  onClick={onCancelEdit}
                  disabled={taskMutationBusy}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <>
              <button
                className={`task-circle ${task.state === 'done' ? 'done' : ''}`}
                onClick={() => onToggle(task)}
                aria-label={task.state === 'done' ? `Mark ${task.title} as pending` : `Mark ${task.title} as complete`}
              >
                {task.state === 'done' && <Check size={13} />}
              </button>
              <div className="task-title-group">
                <strong>{task.title}</strong>
                {task.description && <small>{task.description}</small>}
              </div>
              <span className={`priority ${task.priority.toLowerCase()}`}>{task.priority}</span>
              <span className="due"><CalendarDays size={14} /> {formatTaskDeadline(task)}</span>
              <div className="task-row-tools">
                {task.recurrence_id && (
                  <div className="recurrence-controls">
                    <span className={`repeat-badge ${task.recurrence_active ? '' : 'stopped'}`}>
                      <Repeat size={12} /> {task.recurrence_frequency} · {task.recurrence_active ? 'active' : 'stopped'}
                    </span>
                    {task.recurrence_active && (
                      <button
                        className="stop-repeat-button"
                        onClick={() => onStopRecurrence(task.recurrence_id)}
                        aria-label={`Stop repeating ${task.title}`}
                      >
                        Stop
                      </button>
                    )}
                  </div>
                )}
                <div className="task-action-buttons">
                  <button
                    className="task-icon-button"
                    type="button"
                    onClick={() => onOpenAssistant(task)}
                    disabled={taskMutationBusy}
                    aria-label={`Open assistant for ${task.title}`}
                    title="Open task assistant"
                  >
                    <MessageCircle size={14} />
                  </button>
                  <button
                    className="task-icon-button"
                    type="button"
                    onClick={() => onBeginEdit(task)}
                    disabled={taskMutationBusy}
                    aria-label={`Edit ${task.title}`}
                    title="Edit task"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    className="task-icon-button delete"
                    type="button"
                    onClick={() => onDelete(task)}
                    disabled={taskMutationBusy}
                    aria-label={`Delete ${task.title}`}
                    title="Delete task"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  )
}

export default App
