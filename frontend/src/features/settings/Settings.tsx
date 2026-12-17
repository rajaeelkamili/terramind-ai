// Settings — account, language, data mode and API access.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LogIn, LogOut } from 'lucide-react'
import { useState } from 'react'
import { useI18n } from '../../app/i18n'
import { Dossier, PageHead, Sec, Seg } from '../../components/kit'
import { Callout, useMission } from '../../components/ui'
import { useAuth, useHealth } from '../../hooks/useApi'
import { ApiError, auth, post } from '../../services/api'
import type { Token } from '../../types/api'

export default function Settings() {
  const { user } = useAuth()
  const { lang, setLang } = useI18n()
  const fr = lang === 'fr'
  const mission = useMission('settings')
  const health = useHealth()
  const qc = useQueryClient()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const login = useMutation({
    mutationFn: () => post<Token>('/auth/login', { email, password }),
    onSuccess: (t) => { auth.set(t.access_token); setPassword(''); void qc.invalidateQueries() },
  })
  const sections = [
    { id: 'account', label: fr ? 'Compte' : 'Account' },
    { id: 'lang', label: fr ? 'Langue' : 'Language' },
    { id: 'mode', label: fr ? 'Mode de données' : 'Data mode' },
    { id: 'api', label: 'API' },
  ]
  return (
    <Dossier sections={sections} head={<PageHead kicker={fr ? 'Paramètres' : 'Settings'} title={fr ? 'Compte, langue et données' : 'Account, language and data'} question={mission.question} />}>
      <Sec id="account" title={fr ? 'Compte' : 'Account'}>
        {user ? (
          <div className="stack" style={{ maxWidth: 520 }}>
            <dl className="kv"><dt>{fr ? 'Nom' : 'Name'}</dt><dd>{user.full_name || '—'}</dd><dt>Email</dt><dd>{user.email}</dd><dt>{fr ? 'Rôle' : 'Role'}</dt><dd>{user.role}</dd></dl>
            <button className="btn ghost" style={{ justifySelf: 'start', width: 'max-content' }} onClick={() => { auth.set(null); void qc.invalidateQueries() }}><LogOut />{fr ? 'Se déconnecter' : 'Sign out'}</button>
          </div>
        ) : (
          <div className="two">
            <form className="stack" onSubmit={(e) => { e.preventDefault(); login.mutate() }} style={{ maxWidth: 420 }}>
              <label className="field">Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
              <label className="field">{fr ? 'Mot de passe' : 'Password'}<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
              <button className="btn" type="submit" disabled={login.isPending} style={{ width: 'max-content' }}><LogIn />{login.isPending ? (fr ? 'Connexion…' : 'Signing in…') : (fr ? 'Se connecter' : 'Sign in')}</button>
              {login.error && <p role="alert" className="form-err">{login.error instanceof ApiError ? login.error.message : (fr ? 'Échec de la connexion' : 'Sign-in failed')}</p>}
            </form>
            <p className="method" style={{ margin: 0 }}>{fr ? 'La consultation est ouverte à tous. Un compte analyste permet de lancer des tâches et des rapports ; un compte admin ajoute la gestion des utilisateurs et le journal d’audit. Le premier admin est créé depuis TM_ADMIN_EMAIL / TM_ADMIN_PASSWORD dans votre .env.' : 'Browsing is open to everyone. An analyst account can start jobs and reports; admin adds user management and the audit log. The first admin is created from TM_ADMIN_EMAIL / TM_ADMIN_PASSWORD in your .env.'}</p>
          </div>
        )}
      </Sec>
      <Sec id="lang" title={fr ? 'Langue' : 'Language'}>
        <Seg label={fr ? 'Langue' : 'Language'} value={lang} onChange={setLang} options={[['en', 'English'], ['fr', 'Français']]} />
        <p className="method" style={{ margin: 0, maxWidth: '64ch' }}>{fr ? 'L’interface est traduite. Les textes scientifiques de l’API restent en anglais tant qu’une traduction relue n’existe pas — ils ne sont jamais traduits automatiquement. L’arabe (RTL) est prévu dans l’architecture mais pas encore traduit.' : 'The interface is translated. Scientific text from the API stays in English until reviewed translations exist — it is never machine-translated. Arabic (RTL) is prepared in the architecture but not yet translated.'}</p>
      </Sec>
      <Sec id="mode" title={fr ? 'Mode de données' : 'Data mode'}>
        <dl className="kv" style={{ maxWidth: 520 }}><dt>{fr ? 'Mode actuel' : 'Current mode'}</dt><dd>{health.data?.data_mode ?? '—'}</dd><dt>{fr ? 'Environnement' : 'Environment'}</dt><dd>{health.data?.env ?? '—'}</dd></dl>
        <Callout>{fr ? <>Le mode est un réglage serveur (<span className="mono">TM_DATA_MODE=real|demo</span>). En démo, une pile inondation synthétique est générée et chaque couche porte la marque « synthétique » ; réel et synthétique ne sont jamais mélangés dans une analyse.</> : <>Data mode is a server setting (<span className="mono">TM_DATA_MODE=real|demo</span>). In demo mode a synthetic flood stack is generated and every layer carries the synthetic mark; real and synthetic data are never mixed in one analysis.</>}</Callout>
      </Sec>
      <Sec id="api" title="API">
        <p style={{ margin: 0 }}>{fr ? 'Documentation OpenAPI interactive' : 'Interactive OpenAPI documentation'} : <a href="/api/docs" target="_blank" rel="noreferrer">/api/docs</a> · {fr ? 'schéma' : 'schema'} <a href="/api/openapi.json" target="_blank" rel="noreferrer">/api/openapi.json</a></p>
        <p className="faint" style={{ margin: 0 }}>{fr ? 'Authentification' : 'Authenticate with'} <span className="mono">POST /api/v1/auth/login</span>, {fr ? 'puis' : 'then send'} <span className="mono">Authorization: Bearer &lt;token&gt;</span>.</p>
      </Sec>
    </Dossier>
  )
}
