import React, { useEffect, useRef, useState } from 'react'
import api from './services/api'
import {
  AudioLines, BarChart3, Bot, CalendarDays, Check, CheckCircle2,
  ChevronRight, Circle, Crown, House, Mic, Plus, Settings, Send, Sparkles,
  Target, Zap
} from 'lucide-react'
import { useAudioRecorder } from './hooks/useAudioRecorder'

const navItems = [
  { label: 'Home', icon: House, active: true },
  { label: 'My Tasks', icon: CheckCircle2 },
  { label: 'Assistant', icon: Sparkles },
  { label: 'Analytics', icon: BarChart3 },
  { label: 'Settings', icon: Settings },
]

const taskTabs = ['All', 'Pending', 'In Progress', 'Completed']

function App() {
  const [connected, setConnected] = useState(false)
  const [goal, setGoal] = useState('')
  const [tasks, setTasks] = useState([])
  const [dataError, setDataError] = useState('')
  const [activeTab, setActiveTab] = useState('All')
  const [assistantMessage, setAssistantMessage] = useState('')
  const [messages, setMessages] = useState([
    { type: 'ai', text: 'Got it! I’ll do this for you.' },
  ])
  const chatThreadRef = useRef(null)
  const persistentDataLoadStarted = useRef(false)
  const [isListening, setIsListening] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [activeNav, setActiveNav] = useState('Home')
  const [voiceStatus, setVoiceStatus] = useState('')
  const [voiceAudio, setVoiceAudio] = useState('')
  const { start: startRecording, send: sendRecording } = useAudioRecorder()

  useEffect(() => {
    api.get('/health')
      .then(() => setConnected(true))
      .catch(() => setConnected(false))
  }, [])

  useEffect(() => {
    if (persistentDataLoadStarted.current) return
    persistentDataLoadStarted.current = true
    const loadPersistentData = async () => {
      try {
        const [taskResponse, historyResponse] = await Promise.all([
          api.get('/tasks'),
          api.get('/ai/history'),
        ])
        const loadedTasks = taskResponse.data.data
        const history = historyResponse.data.data
        const cachedTaskData = localStorage.getItem('actora.tasks')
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

        setTasks(loadedTasks)
        setMessages(history.length
          ? history.map(message => ({
            type: message.role === 'assistant' ? 'ai' : 'user',
            text: message.content,
          }))
          : [{ type: 'ai', text: 'How can I help you?' }])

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
            localStorage.setItem('actora.tasks', JSON.stringify(remainingCachedTasks))
            continue
          }
          const response = await api.post('/tasks', cachedTask)
          mergedTasks.push(response.data.data)
          remainingCachedTasks.shift()
          localStorage.setItem('actora.tasks', JSON.stringify(remainingCachedTasks))
        }
        localStorage.removeItem('actora.tasks')

        setTasks(mergedTasks)
        setDataError('')
      } catch (error) {
        setDataError(error.response?.data?.detail || 'Could not load saved tasks and chat history.')
      }
    }
    loadPersistentData()
  }, [])

  useEffect(() => {
    const thread = chatThreadRef.current
    if (thread) thread.scrollTop = thread.scrollHeight
  }, [messages, aiBusy])

  const handleDescribe = async () => {
    if (!goal.trim() || aiBusy) return
    const prompt = goal.trim()
    setMessages(current => [...current, { type: 'user', text: prompt }])
    setAiBusy(true)
    try {
      let taskResponse
      try {
        taskResponse = await api.post('/tasks', {
          title: prompt,
          priority: 'Medium',
          due: 'Today',
        })
      } catch (error) {
        const errorMessage = error.response?.data?.detail || 'Could not save the task.'
        setDataError(errorMessage)
        setMessages(current => [...current, {
          type: 'ai',
          text: `I couldn't save that task: ${errorMessage}`,
        }])
        return
      }

      setTasks(current => [...current, taskResponse.data.data])
      setGoal('')
      setDataError('')

      try {
        const res = await api.post('/ai/chat', { prompt })
        const body = res.data?.data
        const text = body?.choices?.[0]?.message?.content
          || body?.message
          || 'I have turned your goal into an action plan.'
        setMessages(current => [...current, { type: 'ai', text }])
      } catch (error) {
        const errorMessage = error.response?.data?.detail || 'AI service is currently unavailable.'
        setMessages(current => [...current, {
          type: 'ai',
          text: `Task added. I couldn't create an AI plan right now: ${errorMessage}`,
        }])
      }
    } finally {
      setAiBusy(false)
    }
  }

  const handleSend = async () => {
    if (!assistantMessage.trim()) return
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
      setMessages(current => [...current, { type: 'ai', text }])
    } catch (error) {
      setMessages(current => [...current, {
        type: 'ai',
        text: error.response?.data?.detail || 'Could not save the message or get an AI response.',
      }])
    } finally {
      setAiBusy(false)
    }
  }

  const handleVoice = async () => {
    setIsListening(true)
    setVoiceAudio('')
    setVoiceStatus('Listening...')
    try {
      const blob = await startRecording()
      setVoiceStatus('Processing...')
      const result = await sendRecording(blob)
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
      setVoiceStatus(result.warning || 'Voice action complete')
    } catch (error) {
      setVoiceStatus(error.response?.data?.detail || error.message || 'Voice recording failed')
    } finally {
      setIsListening(false)
    }
  }

  const handleNavigation = (label) => {
    setActiveNav(label)
    if (label === 'My Tasks') document.querySelector('.tasks-panel')?.scrollIntoView({ behavior: 'smooth' })
    if (label === 'Assistant') document.querySelector('.assistant-panel')?.scrollIntoView({ behavior: 'smooth' })
    if (label === 'Analytics') document.querySelector('.progress-panel')?.scrollIntoView({ behavior: 'smooth' })
  }

  const toggleTask = (index) => {
    const task = tasks[index]
    const state = task.state === 'done' ? 'pending' : 'done'
    api.patch(`/tasks/${task.id}`, { state })
      .then(response => {
        setTasks(current => current.map((item, taskIndex) =>
          taskIndex === index ? response.data.data : item
        ))
        setDataError('')
      })
      .catch(error => setDataError(error.response?.data?.detail || 'Could not update this task.'))
  }

  const handleClearHistory = async () => {
    try {
      await api.delete('/ai/history')
      setMessages([{ type: 'ai', text: 'How can I help you?' }])
      setDataError('')
    } catch (error) {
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
  const progress = Math.round((completedCount / tasks.length) * 100)

  return (
    <main className="app-shell">
      <header className="brand-header">
        <div className="brand-title">
          <span>ACTORA AI</span>
          <small>From Intention to Execution.</small>
        </div>
        <div className="tagline">
          <strong>Stop Procrastinating...</strong>
          <span>Let Your AI Agent Do the Work!</span>
        </div>
      </header>

      <section className="dashboard">
        <aside className="sidebar">
          <div className="actora-mark">A</div>
          <nav>
            {navItems.map(({ label, icon: Icon }) => (
              <button
                className={`nav-item ${activeNav === label ? 'active' : ''}`}
                onClick={() => handleNavigation(label)}
                key={label}
              >
                <Icon size={18} strokeWidth={2.4} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <div className="champion-card">
            <Crown size={22} fill="#fff2a8" />
            <strong>Be the 1%</strong>
            <span>Get things done!</span>
          </div>
        </aside>

        <div className="workspace">
          <section className="welcome-banner">
            <div className="agent-avatar">A</div>
            <div>
              <h1>Welcome, Buddy! <span>👋</span></h1>
              <p>Tell me what you want, and I'll plan, prioritize<br />and complete it for you. <span>🚀</span></p>
            </div>
            <div className="profile-status">
              <span className={connected ? 'online-dot connected' : 'online-dot'} />
              <strong>{connected ? 'Online' : 'Offline'}</strong>
              <div className="profile-bubble">👤</div>
            </div>
          </section>

          <section className="goal-bar">
            <button
              className="mic-button"
              aria-label="Voice input"
              onClick={handleVoice}
              disabled={isListening}
            >
              <Mic size={20} />
            </button>
            <input
              value={goal}
              onChange={event => setGoal(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  handleDescribe()
                }
              }}
              placeholder='Tell me what to do... (e.g. "Finish my Python project")'
            />
            <AudioLines size={24} className="audio-icon" />
            <button
              className="add-task-button"
              onClick={handleDescribe}
              disabled={!goal.trim() || aiBusy}
            >
              <Plus size={15} /> Add task
            </button>
            <button className="speak-button" onClick={handleVoice} disabled={isListening}>
              {isListening ? 'Listening...' : 'Speak'}
            </button>
          </section>
          {voiceStatus && (
            <div className="voice-result">
              <div className="voice-status">{voiceStatus}</div>
              {voiceAudio && <audio controls src={voiceAudio}>Audio playback is not supported.</audio>}
            </div>
          )}
          {dataError && <div className="data-error" role="alert">{dataError}</div>}

          <section className="quick-actions">
            <button onClick={() => setGoal('Finish college assignment')}>
              <StarIcon /> Finish college assignment
            </button>
            <button onClick={() => setGoal('Plan my study schedule')}>
              <CalendarDays size={15} /> Plan my study schedule
            </button>
            <button onClick={() => setGoal('Build a project')}>
              <Bot size={15} /> Build a project
            </button>
            <button onClick={() => setGoal('Organize my day')}>
              <CheckCircle2 size={15} /> Organize my day
            </button>
          </section>

          <section className="feature-grid">
            <FeatureCard number="1" title="Describe What You Want" accent>
              <p>Just tell your goal in simple words. The AI understands it!</p>
              <button onClick={() => setGoal('Prepare for exams')}>"Prepare for exams"</button>
              <div className="robot-bot">🤖</div>
            </FeatureCard>

            <FeatureCard number="2" title="Voice to Action">
              <p>Speak naturally, and Sarvam AI will convert it into actions.</p>
              <div className="voice-wave"><i /><i /><i /><i /><i /></div>
              <span className="sarvam-badge">S <small>Powered by<br />Sarvam AI</small></span>
            </FeatureCard>

            <FeatureCard number="3" title="Priority">
              <p>Have multiple tasks?<br />We'll set the right priority.</p>
              <div className="priority-lines">
                <span className="red">★ Do First</span>
                <span>○ Do Next</span>
                <span>○ Do Later</span>
              </div>
              <div className="target-icon"><Target size={30} /></div>
            </FeatureCard>

            <FeatureCard number="4" title="Task Autopsy">
              <p>We detect where you get stuck and help you complete it or resume it.</p>
              <div className="mini-orbit">●</div>
              <span className="floating-note">You were stuck at:<br />Writing the code...</span>
            </FeatureCard>

            <FeatureCard number="5" title="Digital Employee">
              <p>An AI worker who completes tasks for you and explains what it did!</p>
              <div className="robot-bot small">🤖</div>
              <div className="check-stack">
                <span><Check size={12} /> Code written</span>
                <span><Check size={12} /> File generated</span>
                <span><Check size={12} /> Report ready</span>
              </div>
            </FeatureCard>

            <FeatureCard number="6" title="Operation Rescue">
              <p>If you give up, we step in! We'll complete the task on our own.</p>
              <span className="rescue-shield">✓</span>
              <span className="completed-pill">Task Completed ✓</span>
            </FeatureCard>
          </section>

          <section className="bottom-grid">
            <section className="panel tasks-panel">
              <div className="panel-title">
                <div><CheckCircle2 size={16} /> <strong>My Tasks</strong></div>
                <button>View All <ChevronRight size={14} /></button>
              </div>
              <div className="task-tabs">
                {taskTabs.map(label => {
                  const count = label === 'All'
                    ? tasks.length
                    : label === 'Completed'
                      ? tasks.filter(task => task.state === 'done').length
                      : label === 'Pending'
                        ? tasks.filter(task => task.state === 'pending').length
                        : tasks.filter(task => task.state === 'in_progress').length
                  return (
                  <button
                    className={activeTab === label ? 'active' : ''}
                    onClick={() => setActiveTab(label)}
                    key={label}
                  >
                    {label} ({count})
                  </button>
                  )
                })}
              </div>
              <div className="task-list">
                {visibleTasks.map((task, index) => (
                  <div className="task-row" key={task.title}>
                    <button
                      className={`task-circle ${task.state === 'done' ? 'done' : ''}`}
                      onClick={() => toggleTask(tasks.indexOf(task))}
                    >
                      {task.state === 'done' && <Check size={13} />}
                    </button>
                    <strong>{task.title}</strong>
                    <span className={`priority ${task.priority.toLowerCase()}`}>{task.priority}</span>
                    <span className="due"><CalendarDays size={12} /> {task.due}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel assistant-panel">
              <div className="panel-title">
                <div><Sparkles size={16} /> <strong>AI Assistant</strong></div>
                <button onClick={handleClearHistory}>Clear</button>
              </div>
              <div className="assistant-content">
                <button className="suggestion" onClick={() => setAssistantMessage('Complete my Python project')}>
                  Complete my Python project
                </button>
                <div className="chat-copy" ref={chatThreadRef} aria-live="polite">
                  {messages.map((message, index) => (
                    <div className={`chat-bubble ${message.type}`} key={index}>{message.text}</div>
                  ))}
                  {aiBusy && <div className="chat-bubble ai thinking">Thinking...</div>}
                </div>
                <div className="chat-input">
                  <input
                    value={assistantMessage}
                    onChange={event => setAssistantMessage(event.target.value)}
                    onKeyDown={event => event.key === 'Enter' && handleSend()}
                    placeholder="Ask me anything..."
                  />
                  <button onClick={handleSend}><Send size={16} fill="currentColor" /></button>
                </div>
              </div>
            </section>

            <section className="side-progress">
              <section className="panel progress-panel">
                <div className="panel-title">
                  <div><BarChart3 size={16} /> <strong>Today's Progress</strong></div>
                </div>
                <div className="progress-content">
                  <div className="progress-ring" style={{ '--progress': `${progress * 3.6}deg` }}>
                    <span>{progress}%</span>
                  </div>
                  <div className="progress-stats">
                    <strong>{completedCount}/{tasks.length} Tasks Done</strong>
                    <span className="trend">↑ +25%</span>
                    <small>"You're in track to become the top 1%" 🏆</small>
                  </div>
                </div>
              </section>
              <section className="panel activity-panel">
                <div className="panel-title">
                  <div><Zap size={16} /> <strong>Recent Activity</strong></div>
                  <button>View All</button>
                </div>
                <div className="activity-row"><CheckCircle2 size={15} /><span>Completed: Study DMGT for exams</span><small>2 min ago</small></div>
                <div className="activity-row"><Circle size={13} /><span>Digital Employee finished your report</span><small>10 min ago</small></div>
              </section>
            </section>
          </section>
        </div>
      </section>
      {isListening && <div className="listening-toast"><Mic size={16} /> Listening...</div>}
    </main>
)
}

function FeatureCard({ number, title, accent, children }) {
  return (
    <article className={`feature-card ${accent ? 'accent' : ''}`}>
      <span className="feature-number">{number}</span>
      <div>
        <h3>{title}</h3>
        {children}
      </div>
    </article>
  )
}

function StarIcon() {
  return <span className="star-icon">☆</span>
}

export default App
