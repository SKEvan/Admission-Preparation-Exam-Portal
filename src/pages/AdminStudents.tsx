import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase, type Profile } from '../lib/supabase';
import { fmtDate } from '../lib/format';

async function callApi(body: Record<string, unknown>) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch('/api/students', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token}` },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({ error: `Server error (${res.status})` }));
  if (!res.ok) throw new Error(out.error ?? `Error ${res.status}`);
  return out;
}

export default function AdminStudents() {
  const [list, setList] = useState<Profile[] | null>(null);
  const [form, setForm] = useState({ full_name: '', username: '', password: '' });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('profiles').select('*').eq('role', 'student').order('created_at');
    if (error) setErr(error.message); else setList(data as Profile[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function create(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(''); setMsg('');
    try {
      await callApi({ action: 'create', ...form });
      setMsg(`Created. Give the student → username: ${form.username.toLowerCase()}  password: ${form.password}`);
      setForm({ full_name: '', username: '', password: '' });
      void load();
    } catch (e) { setErr(String((e as Error).message)); } finally { setBusy(false); }
  }

  async function reset(p: Profile) {
    const pw = prompt(`New password for ${p.full_name || p.username} (min 6 characters):`);
    if (!pw) return;
    try { await callApi({ action: 'reset', id: p.id, password: pw }); setMsg(`Password changed for ${p.username}.`); }
    catch (e) { setErr(String((e as Error).message)); }
  }

  async function remove(p: Profile) {
    if (!confirm(`Delete ${p.full_name || p.username} and all their results?`)) return;
    try { await callApi({ action: 'delete', id: p.id }); void load(); }
    catch (e) { setErr(String((e as Error).message)); }
  }

  return (
    <>
      <h2>Students</h2>
      <form className="card form-grid" onSubmit={create}>
        <label>Full name<input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required /></label>
        <label>Username<input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })}
          autoCapitalize="none" placeholder="e.g. rahim" required /></label>
        <label>Password<input value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} minLength={6} required /></label>
        <div className="row end"><button className="btn primary" disabled={busy}>{busy ? 'Creating…' : 'Add student'}</button></div>
      </form>
      {msg && <p className="ok-text">{msg}</p>}
      {err && <p className="error">{err}</p>}
      {!list ? <div className="spinner" /> : list.length === 0 ? <div className="card muted">No students yet.</div> : (
        <div className="table-wrap card">
          <table>
            <thead><tr><th>Name</th><th>Username</th><th>Added</th><th></th></tr></thead>
            <tbody>{list.map((p) => (
              <tr key={p.id}>
                <td>{p.full_name}</td><td><code>{p.username}</code></td><td className="muted small">{fmtDate(p.created_at)}</td>
                <td className="row"><button className="btn small" onClick={() => reset(p)}>Change password</button>
                  <button className="btn small ghost" onClick={() => remove(p)}>Delete</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
