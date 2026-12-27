import React, { useEffect, useRef, useState } from 'react'
import api from './services/api'
import {
  BarChart3, Bell, CalendarDays, Check, CheckCircle2, Clock,
  ChevronRight, Circle, ListTodo, LogOut, Mic, Plus, Repeat, Search, Send, Sparkles,
} from 'lucide-react'
import { useAudioRecorder } from './hooks/useAudioRecorder'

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
  const [authMode, setAuthMode] = useState('login')
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [goal, setGoal] = useState('')
  const [deadline, setDeadline] = useState(() => localDateTimeValue(new Date(Date.now() + 60 * 60 * 1000)))
  const [repeatFrequency, setRepeatFrequency] = useState('none')
  const [weeklyDays, setWeeklyDays] = useState([((new Date().getDay() + 6) % 7)])
  const [notificationPermission, setNotificationPermission] = useState(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
  )
  const [notificationMessage, setNotificationMessage] = useState('')
  const [tasks, setTasks] = useState([])
  const [dataError, setDataError] = useState('')
  const [activeTab, setActiveTab] = useState('All')
  const [assistantMessage, setAssistantMessage] = useState('')
  const [messages, setMessages] = useState([
    { type: 'ai', text: 'Got it! I’ll do this for you.' },
  ])
  const chatThreadRef = useRef(null)
  const legacyCacheUserId = useRef(null)
  const authUserIdRef = useRef(null)
  const [isListening, setIsListening] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [activeNav, setActiveNav] = useState('Tasks')
  const [searchQuery, setSearchQuery] = useState('')
  const [voiceStatus, setVoiceStatus] = useState('')
  const [voiceAudio, setVoiceAudio] = useState('')
  const { start: startRecording, send: sendRecording } = useAudioRecorder()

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
      setMessages([])
      return undefined
    }
    let active = true
    const loadPersistentData = async () => {
      try {
        const [taskResponse, historyResponse] = await Promise.all([
          api.get('/tasks'),
          api.get('/ai/history'),
        ])
        const loadedTasks = taskResponse.data.data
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
          setMessages([])
          setGoal('')
          setAssistantMessage('')
          setSearchQuery('')
          setActiveNav('Tasks')
          setActiveTab('All')
          setAiBusy(false)
          setIsListening(false)
          setAuthError('Your session expired. Please sign in again.')
        } else {
          setDataError(error.response?.data?.detail || 'Could not load saved tasks and chat history.')
        }
      }
    }
    loadPersistentData()
    return () => { active = false }
  }, [authUser])

  const handleAuthSubmit = async (event) => {
    event.preventDefault()
    if (authBusy) return
    setAuthBusy(true)
    setAuthError('')
    try {
      const endpoint = authMode === 'register' ? '/auth/register' : '/auth/login'
      const response = await api.post(endpoint, { email: authEmail, password: authPassword })
      const user = response.data.data
      legacyCacheUserId.current = response.data.claimed_legacy_data ? user.id : null
      authUserIdRef.current = user.id
      setTasks([])
      setMessages([])
      setGoal('')
      setAssistantMessage('')
      setSearchQuery('')
      setActiveNav('Tasks')
      setActiveTab('All')
      setDataError('')
      setAiBusy(false)
      setIsListening(false)
      setVoiceStatus('')
      setVoiceAudio('')
      setAuthUser(user)
      setAuthPassword('')
    } catch (error) {
      setAuthError(error.response?.data?.detail || 'Could not sign in. Please try again.')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout')
      authUserIdRef.current = null
      setAuthUser(null)
      setTasks([])
      setMessages([])
      setGoal('')
      setAssistantMessage('')
      setSearchQuery('')
      setActiveNav('Tasks')
      setActiveTab('All')
      setAiBusy(false)
      setIsListening(false)
      setVoiceStatus('')
      setVoiceAudio('')
      setDataError('')
      setAuthError('')
      setAuthMode('login')
    } catch (error) {
      setDataError(error.response?.data?.detail || 'Could not sign out. Please try again.')
    }
  }

  useEffect(() => {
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

  const handleDescribe = async () => {
    if (!goal.trim() || aiBusy) return
    const userId = authUser.id
    const prompt = goal.trim()
    const dueAt = new Date(deadline)
    if (!deadline || Number.isNaN(dueAt.getTime())) {
      setDataError('Choose a valid deadline date and time.')
      return
    }
    setMessages(current => [...current, { type: 'user', text: prompt }])
    setAiBusy(true)
    try {
      let taskResponse
      try {
        const taskPayload = {
          title: prompt,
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
        setMessages(current => [...current, {
          type: 'ai',
          text: `I couldn't save that task: ${errorMessage}`,
        }])
        return
      }

      if (authUserIdRef.current !== userId) return
      setTasks(current => [...current, taskResponse.data.data])
      setGoal('')
      setDataError('')

      try {
        const res = await api.post('/ai/chat', { prompt })
        const body = res.data?.data
        const text = body?.choices?.[0]?.message?.content
          || body?.message
          || 'I have turned your goal into an action plan.'
        if (authUserIdRef.current !== userId) return
        setMessages(current => [...current, { type: 'ai', text }])
      } catch (error) {
        if (authUserIdRef.current !== userId) return
        const errorMessage = error.response?.data?.detail || 'AI service is currently unavailable.'
        setMessages(current => [...current, {
          type: 'ai',
          text: `Task added. I couldn't create an AI plan right now: ${errorMessage}`,
        }])
      }
    } finally {
      if (authUserIdRef.current === userId) setAiBusy(false)
    }
  }

  const handleSend = async () => {
    if (!assistantMessage.trim() || aiBusy) return
    const userId = authUser.id
    const prompt = assistantMessage.trim()
    setMessages(current => [...current, { type: 'user', text: prompt }])
    setAssistantMessage('')
    setAiBusy(true)
    try {
      const res = await api.post('/ai/chat', { prompt })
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
    const userId = authUser.id
    setIsListening(true)
    setVoiceAudio('')
    setVoiceStatus('Listening... Speak your task for up to 10 seconds.')
    try {
      const blob = await startRecording()
      setVoiceStatus('Processing...')
      const result = await sendRecording(blob, {
        deadline,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        frequency: repeatFrequency,
        weekdays: weeklyDays,
      })
      if (authUserIdRef.current !== userId) return
      const transcription = result.transcription
      if (transcription) {
        setMessages(current => [...current, { type: 'user', text: transcription }])
      }
      if (result.task) {
        setTasks(current => [...current, result.task])
        setGoal('')
      } else if (transcription) {
        setGoal(transcription)
      }
      const planText = result.plan?.choices?.[0]?.message?.content
      if (planText) setMessages(current => [...current, { type: 'ai', text: planText }])
      if (result.audio_base64) {
        setVoiceAudio(`data:${result.audio_content_type || 'audio/wav'};base64,${result.audio_base64}`)
      }
      setVoiceStatus(result.warning || (result.task ? 'Task added from voice.' : 'No task was returned from voice processing.'))
    } catch (error) {
      if (authUserIdRef.current !== userId) return
      setVoiceStatus(error.response?.data?.detail || error.message || 'Voice recording failed')
    } finally {
      if (authUserIdRef.current === userId) setIsListening(false)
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
        setDataError('')
      })
      .catch(error => {
        if (authUserIdRef.current !== userId) return
        setDataError(error.response?.data?.detail || 'Could not update this task.')
      })
  }

  const handleClearHistory = async () => {
    const userId = authUser.id
    try {
      await api.delete('/ai/history')
      if (authUserIdRef.current !== userId) return
      setMessages([{ type: 'ai', text: 'How can I help you?' }])
      setDataError('')
    } catch (error) {
      if (authUserIdRef.current !== userId) return
      setDataError(error.response?.data?.detail || 'Could not clear chat history.')
    }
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

  if (!authReady) {
    return <main className="auth-loading"><span className="brand-mark">A</span><p>Checking your session...</p></main>
  }

  if (!authUser) {
    return (
      <AuthScreen
        mode={authMode}
        onModeChange={mode => { setAuthMode(mode); setAuthError('') }}
        email={authEmail}
        onEmailChange={setAuthEmail}
        password={authPassword}
        onPasswordChange={setAuthPassword}
        onSubmit={handleAuthSubmit}
        busy={authBusy}
        error={authError}
      />
    )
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
                  <button className="mic-button" aria-label="Add task by voice" onClick={handleVoice} disabled={isListening}>
                    <Mic size={19} />
                  </button>
                </div>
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
                  disabled={!goal.trim() || !deadline || aiBusy || (repeatFrequency === 'weekly' && weeklyDays.length === 0)}
                >
                  <Plus size={16} /><span>Add task</span>
                </button>
              </div>
              {voiceStatus && (
                <div className="voice-result">
                  <div className="voice-status">{voiceStatus}</div>
                  {voiceAudio && <audio controls src={voiceAudio}>Audio playback is not supported.</audio>}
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
                  emptyMessage={activeTab === 'All' ? 'Nothing on your list yet. Add your first task above.' : `No ${activeTab.toLowerCase()} tasks yet.`}
                />
              </section>
              <div className="page-footnote"><Sparkles size={15} /> One task at a time. You’ve got this.</div>
            </section>
          )}

          {activeNav === 'AI Assistant' && (
            <section className="page-content assistant-page">
              <PageHeading eyebrow="YOUR THOUGHT PARTNER" title="AI assistant" description="Talk through your goals, get unstuck, or turn an idea into a plan." />
              <section className="panel assistant-panel">
                <div className="panel-heading assistant-heading">
                  <div><span className="assistant-avatar"><Sparkles size={17} /></span><span><strong>Actora assistant</strong><small>Here to help you make progress</small></span></div>
                  <button className="text-button" onClick={handleClearHistory}>Clear chat</button>
                </div>
                <div className="assistant-content">
                  <div className="chat-copy" ref={chatThreadRef} aria-live="polite">
                    {messages.map((message, index) => (
                      <div className={`chat-message ${message.type}`} key={index}>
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
                    />
                    <button onClick={handleSend} aria-label="Send message" disabled={!assistantMessage.trim() || aiBusy}><Send size={17} /></button>
                  </div>
                </div>
              </section>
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

function AuthScreen({
  mode,
  onModeChange,
  email,
  onEmailChange,
  password,
  onPasswordChange,
  onSubmit,
  busy,
  error,
}) {
  const isRegistering = mode === 'register'
  return (
    <main className="auth-shell">
      <header className="auth-topbar">
        <div className="brand-title">
          <span className="brand-mark">A</span>
          <div><strong>actora</strong><small>MAKE IT HAPPEN</small></div>
        </div>
        <span className="auth-tagline">Your goals, all in one place <Sparkles size={15} /></span>
      </header>
      <section className="auth-card">
        <div className="auth-card-spark" aria-hidden="true">✦</div>
        <span className="auth-eyebrow">A FRESH START, EVERY DAY</span>
        <h1>{isRegistering ? 'Create your account' : 'Welcome back'}</h1>
        <p className="auth-description">
          {isRegistering
            ? 'Make a little space for your goals. Your tasks and progress are just for you.'
            : 'Sign in to pick up right where you left off.'}
        </p>
        <div className="auth-tabs" role="tablist" aria-label="Account">
          <button className={!isRegistering ? 'active' : ''} type="button" role="tab" aria-selected={!isRegistering} onClick={() => onModeChange('login')}>Log in</button>
          <button className={isRegistering ? 'active' : ''} type="button" role="tab" aria-selected={isRegistering} onClick={() => onModeChange('register')}>Create account</button>
        </div>
        <form className="auth-form" onSubmit={onSubmit}>
          <label htmlFor="auth-email">Email address</label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            maxLength={254}
            value={email}
            onChange={event => onEmailChange(event.target.value)}
            placeholder="you@example.com"
            required
          />
          <label htmlFor="auth-password">Password</label>
          <input
            id="auth-password"
            type="password"
            autoComplete={isRegistering ? 'new-password' : 'current-password'}
            minLength={8}
            maxLength={128}
            value={password}
            onChange={event => onPasswordChange(event.target.value)}
            placeholder={isRegistering ? 'At least 8 characters' : 'Enter your password'}
            required
          />
          {error && <div className="auth-error" role="alert">{error}</div>}
          <button className="auth-submit" type="submit" disabled={busy || !email.trim() || !password}>
            {busy ? 'One moment...' : isRegistering ? 'Create my account' : 'Log in'}
          </button>
        </form>
        <div className="auth-privacy"><CheckCircle2 size={15} /> Your tasks and progress are private to your account.</div>
      </section>
    </main>
  )
}

function TaskList({ tasks, onToggle, onStopRecurrence, emptyMessage }) {
  if (!tasks.length) return <div className="task-empty">{emptyMessage}</div>
  return (
    <div className="task-list">
      {tasks.map(task => (
        <div className={`task-row ${task.state === 'done' ? 'completed' : ''}`} key={task.id}>
          <button
            className={`task-circle ${task.state === 'done' ? 'done' : ''}`}
            onClick={() => onToggle(task)}
            aria-label={task.state === 'done' ? `Mark ${task.title} as pending` : `Mark ${task.title} as complete`}
          >
            {task.state === 'done' && <Check size={13} />}
          </button>
          <strong>{task.title}</strong>
          <span className={`priority ${task.priority.toLowerCase()}`}>{task.priority}</span>
          <span className="due"><CalendarDays size={14} /> {formatTaskDeadline(task)}</span>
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
        </div>
      ))}
    </div>
  )
}

export default App
