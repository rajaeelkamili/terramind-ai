import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LogIn, LogOut } from 'lucide-react'
import { useState } from 'react'
import { useI18n } from '../../app/i18n'
import { Callout, Panel, Mission } from '../../components/ui'
import { useAuth, useHealth } from '../../hooks/useApi'
import { ApiError, auth, post } from '../../services/api'
import type { Token } from '../../types/api'

export default function Settings() {
  const { user } = useAuth()
  const { lang, setLang } = useI18n()
  const health = useHealth()
  const qc = useQueryClient()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const login = useMutation({
    mutationFn: () => post<Token>('/auth/login', { email, password }),
    onSuccess: (t) => { auth.set(t.access_token); setPassword(''); qc.invalidateQueries() },
  })
  return (
    <div className="page">
      <div className="hero"><div><div className="eyebrow">Settings</div><h2>Account, language and data mode</h2></div></div>
      <Mission k="settings" />
      <div className="grid cols-12">
        <Panel className="span-6" title="Account">
          {user ? (
            <div className="stack" style={{ gap: 10 }}>
              <dl className="kv"><dt>Name</dt><dd>{user.full_name || '—'}</dd><dt>Email</dt><dd>{user.email}</dd><dt>Role</dt><dd><span className="badge neutral">{user.role}</span></dd></dl>
              <button className="btn ghost" onClick={() => { auth.set(null); qc.invalidateQueries() }}><LogOut />Sign out</button>
            </div>
          ) : (
            <form className="stack" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); login.mutate() }}>
              <label className="stack" style={{ gap: 4 }}><span className="faint" style={{ fontSize: 12 }}>Email</span><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
              <label className="stack" style={{ gap: 4 }}><span className="faint" style={{ fontSize: 12 }}>Password</span><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
              <button className="btn primary" type="submit" disabled={login.isPending}><LogIn />Sign in</button>
              {login.error && <div role="alert" style={{ color: 'var(--critical)', fontSize: 12 }}>{login.error instanceof ApiError ? login.error.message : 'Sign-in failed'}</div>}
              <div className="faint" style={{ fontSize: 12 }}>Browsing is open to everyone. Signing in as <strong>analyst</strong> enables jobs and reports; <strong>admin</strong> adds user management and the audit log. The first admin is created from <span className="mono">TM_ADMIN_EMAIL / TM_ADMIN_PASSWORD</span> in your <span className="mono">.env</span>.</div>
            </form>
          )}
        </Panel>
        <Panel className="span-6" title="Language">
          <div className="seg">{([['en', 'English'], ['fr', 'Français']] as const).map(([k, l]) => <button key={k} aria-pressed={lang === k} onClick={() => setLang(k)}>{l}</button>)}</div>
          <p className="faint" style={{ fontSize: 12 }}>Navigation is translated. Scientific text from the API stays in English until reviewed translations exist — it is never machine-generated. Arabic (RTL) is prepared in the architecture but not yet translated.</p>
        </Panel>
        <Panel className="span-6" title="Data mode">
          <dl className="kv"><dt>Current mode</dt><dd><span className="badge neutral">{health.data?.data_mode ?? '—'}</span></dd><dt>Environment</dt><dd>{health.data?.env}</dd></dl>
          <Callout>Data mode is a server setting (<span className="mono">TM_DATA_MODE=real|demo</span>). In demo mode a synthetic flood stack is generated and every layer carries the <strong>synthetic</strong> badge; real and synthetic data are never mixed in one analysis.</Callout>
        </Panel>
        <Panel className="span-6" title="API">
          <p style={{ marginTop: 0 }}>Interactive OpenAPI documentation: <a href="/api/docs" target="_blank" rel="noreferrer">/api/docs</a> · schema <a href="/api/openapi.json" target="_blank" rel="noreferrer">/api/openapi.json</a></p>
          <p className="faint" style={{ fontSize: 12 }}>Authenticate with <span className="mono">POST /api/v1/auth/login</span> and send <span className="mono">Authorization: Bearer &lt;token&gt;</span>.</p>
        </Panel>
      </div>
    </div>
  )
}
