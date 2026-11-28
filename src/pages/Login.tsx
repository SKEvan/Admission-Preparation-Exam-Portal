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
    if (error) setError('ইউজারনেম বা পাসওয়ার্ড ভুল। (Wrong username or password)');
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
