import React, { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRight, BarChart3, CalendarClock, Check, CheckCircle2, Circle,
  ListChecks, LockKeyhole, Mic, Send, Sparkles,
} from 'lucide-react'
import api from '../services/api'

const featureCards = [
  {
    icon: Mic,
    title: 'Speak it into action',
    text: 'Say what you need to do. Live transcription turns your words into a task you can review.',
  },
  {
    icon: Sparkles,
    title: 'Make a clear plan',
    text: 'Chat with your AI assistant to break a big goal into practical next steps.',
  },
  {
    icon: CalendarClock,
    title: 'Keep momentum',
    text: 'Add deadlines and repeat schedules, then see what is coming up in one place.',
  },
]

export default function LoginPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const isRegistering = location.pathname === '/signup'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const switchMode = (registering) => {
    setError('')
    setPassword('')
    navigate(registering ? '/signup' : '/login', { state: null })
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const response = await api.post(isRegistering ? '/auth/register' : '/auth/login', {
        email,
        password,
      })
      navigate('/dashboard', {
        replace: true,
        state: { claimedLegacyData: response.data.claimed_legacy_data },
      })
    } catch (requestError) {
      setError(requestError.response?.data?.detail || 'Could not connect to ACTORA. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="access-page">
      <header className="access-topbar">
        <Link className="brand-title access-brand" to="/" aria-label="ACTORA home">
          <span className="brand-mark">A</span>
          <span><strong>actora</strong><small>MAKE IT HAPPEN</small></span>
        </Link>
        <div className="access-nav">
          <a href="#how-it-helps">Why ACTORA</a>
          <a href="#product-preview">Product preview</a>
          <button type="button" onClick={() => switchMode(false)}>Log in</button>
        </div>
      </header>

      <section className="access-hero">
        <div className="access-intro">
          <span className="access-eyebrow"><Sparkles size={14} /> YOUR AI PERSONAL ACTION AGENT</span>
          <h1>Turn “I should” into <span>“I did.”</span></h1>
          <p className="access-lede">
            ACTORA helps you beat procrastination by turning everyday goals into
            clear tasks, doable plans, and routines you can actually follow.
          </p>
          <div className="access-promise">
            <span><Check size={15} /> Speak or type a goal</span>
            <span><Check size={15} /> Get a practical next step</span>
            <span><Check size={15} /> Keep your progress moving</span>
          </div>

          <div className="access-preview-stack" id="product-preview" aria-label="ACTORA product previews">
            <figure className="product-shot task-shot">
              <figcaption><span>YOUR TASK BOARD</span><span className="shot-live"><i /> TODAY</span></figcaption>
              <div className="shot-dashboard">
                <aside className="shot-sidebar" aria-hidden="true">
                  <b><span className="shot-logo">A</span> actora</b>
                  <span className="shot-nav-active"><ListChecks size={12} /> Tasks</span>
                  <span><CalendarClock size={12} /> Timeline</span>
                  <span><BarChart3 size={12} /> Progress</span>
                </aside>
                <div className="shot-task-content">
                  <small>YOUR DAY, YOUR WAY</small>
                  <strong>My tasks</strong>
                  <div className="shot-task-row"><Circle size={13} /> Plan the week <span>Today</span></div>
                  <div className="shot-task-row"><Circle size={13} /> Finish project outline <span>Tomorrow</span></div>
                  <div className="shot-task-row is-done"><CheckCircle2 size={13} /> Take a short walk <span>Done</span></div>
                  <div className="shot-progress"><i /></div>
                </div>
              </div>
            </figure>

            <figure className="product-shot chat-shot">
              <figcaption><span><Sparkles size={12} /> AI ASSISTANT</span><span className="shot-online">READY</span></figcaption>
              <div className="shot-chat-message user">Help me plan my week around work and exercise.</div>
              <div className="shot-chat-message assistant">
                <span className="shot-ai-icon"><Sparkles size={12} /></span>
                <span>Let’s make it manageable. I’d start with three focused work blocks and two short workouts.</span>
              </div>
              <div className="shot-chat-compose"><span>Ask ACTORA for a plan...</span><span><Send size={12} /></span></div>
            </figure>
          </div>
        </div>

        <section className="access-card" aria-labelledby="access-heading">
          <div className="auth-card-spark" aria-hidden="true">✦</div>
          <span className="auth-eyebrow">A FRESH START, EVERY DAY</span>
          <h2 id="access-heading">{isRegistering ? 'Create your account' : 'Welcome back'}</h2>
          <p className="auth-description">
            {isRegistering
              ? 'Make a little space for your goals. Your tasks and progress are private to you.'
              : 'Sign in to pick up right where you left off.'}
          </p>
          <div className="auth-tabs" role="tablist" aria-label="Account">
            <button
              className={!isRegistering ? 'active' : ''}
              type="button"
              role="tab"
              aria-selected={!isRegistering}
              onClick={() => switchMode(false)}
            >
              Log in
            </button>
            <button
              className={isRegistering ? 'active' : ''}
              type="button"
              role="tab"
              aria-selected={isRegistering}
              onClick={() => switchMode(true)}
            >
              Create account
            </button>
          </div>
          {location.state?.message && (
            <p className="auth-notice" role="status">{location.state.message}</p>
          )}
          <form className="auth-form" onSubmit={handleSubmit}>
            <label htmlFor="access-email">Email address</label>
            <input
              id="access-email"
              type="email"
              autoComplete="email"
              maxLength={254}
              value={email}
              onChange={event => setEmail(event.target.value)}
              placeholder="you@example.com"
              required
            />
            <label htmlFor="access-password">Password</label>
            <input
              id="access-password"
              type="password"
              autoComplete={isRegistering ? 'new-password' : 'current-password'}
              minLength={8}
              maxLength={128}
              value={password}
              onChange={event => setPassword(event.target.value)}
              placeholder={isRegistering ? 'At least 8 characters' : 'Enter your password'}
              required
            />
            {error && <div className="auth-error" role="alert">{error}</div>}
            <button
              className="auth-submit"
              type="submit"
              disabled={busy || !email.trim() || !password}
            >
              {busy
                ? 'One moment...'
                : <>{isRegistering ? 'Create my account' : 'Log in'} <ArrowRight size={15} /></>}
            </button>
          </form>
          <div className="auth-privacy"><LockKeyhole size={14} /> Your tasks and progress stay private.</div>
        </section>
      </section>

      <section className="access-purpose" id="how-it-helps">
        <div className="access-section-heading">
          <span className="access-eyebrow">BUILT FOR FOLLOW-THROUGH</span>
          <h2>Good intentions deserve a next step.</h2>
          <p>
            We built ACTORA for the gap between knowing what matters and getting
            started. It gives your goals a home, a plan, and a little structure
            to help you keep going.
          </p>
        </div>
        <div className="access-features">
          {featureCards.map(({ icon: Icon, title, text }, index) => (
            <article className="access-feature" key={title}>
              <span className={`access-feature-icon feature-${index + 1}`}><Icon size={18} /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>

      <footer className="access-footer">
        <span>ACTORA · Small steps. Big momentum.</span>
        <span>Already have an account? <button type="button" onClick={() => switchMode(false)}>Log in <ArrowRight size={12} /></button></span>
      </footer>
    </main>
  )
}
