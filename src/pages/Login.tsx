import { useState, type FormEvent } from 'react';
import { supabase, usernameToEmail } from '../lib/supabase';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    const { error } = await supabase.auth.signInWithPassword({ email: usernameToEmail(username), password });
    if (error) {
      const m = error.message || '';
      setError(
        /invalid login credentials/i.test(m) ? 'ইউজারনেম বা পাসওয়ার্ড ভুল। (Wrong username or password)'
        : /email not confirmed/i.test(m) ? 'Account not confirmed. In Supabase → Authentication → Users, confirm this user (or recreate it with "Auto Confirm User").'
        : /invalid api key|no api key|fetch|network/i.test(m) ? `Can't reach the database: ${m}. Check VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY in Vercel, then Redeploy.`
        : `Login failed: ${m}`);
    }
    setBusy(false);
  }

  return (
    <div className="center-page">
      <form className="card narrow login" onSubmit={submit}>
        <h1>মডেল টেস্ট</h1>
        <p className="muted">লগ ইন করুন</p>
        <label>ইউজারনেম<input value={username} onChange={(e) => setUsername(e.target.value)}
          autoCapitalize="none" autoCorrect="off" autoComplete="username" required /></label>
        <label>পাসওয়ার্ড<input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password" required /></label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary big" disabled={busy}>{busy ? '...' : 'লগ ইন'}</button>
      </form>
    </div>
  );
}
