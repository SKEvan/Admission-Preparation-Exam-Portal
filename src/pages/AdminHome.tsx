import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, rpc, type Exam, type Attempt, type Profile } from '../lib/supabase';
import { fmtDate, fmtScore, fmtDuration } from '../lib/format';

export default function AdminHome() {
  const [exams, setExams] = useState<Exam[] | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [people, setPeople] = useState<Record<string, Profile>>({});
  const [err, setErr] = useState('');

  useEffect(() => {
    (async () => {
      try {
        await rpc('finalize_expired');
        const [ex, at, pr] = await Promise.all([
          supabase.from('exams').select('*').order('created_at', { ascending: false }),
          supabase.from('attempts').select('*').order('started_at', { ascending: false }).limit(50),
          supabase.from('profiles').select('*'),
        ]);
        const e = ex.error || at.error || pr.error; if (e) throw new Error(e.message);
        setExams(ex.data as Exam[]);
        setAttempts(at.data as Attempt[]);
        setPeople(Object.fromEntries((pr.data as Profile[]).map((p) => [p.id, p])));
      } catch (e) { setErr(String(e)); }
    })();
  }, []);

  if (err) return <p className="error">{err}</p>;
  if (!exams) return <div className="spinner" />;
  const examById = Object.fromEntries(exams.map((e) => [e.id, e]));

  return (
    <>
      <div className="row between">
        <h2>Exams</h2>
        <Link className="btn primary" to="/admin/new">+ New exam (paste questions)</Link>
      </div>
      {exams.length === 0 && <div className="card muted">No exams yet. Click “New exam” and paste your NotebookLM questions.</div>}
      <div className="table-wrap card">
        <table>
          <thead><tr><th>Title</th><th>Questions</th><th>Time</th><th>Status</th><th>Attempts</th><th>Created</th></tr></thead>
          <tbody>
            {exams.map((e) => {
              const n = attempts.filter((a) => a.exam_id === e.id).length;
              return (
                <tr key={e.id}>
                  <td><Link to={`/admin/exam/${e.id}`}><b>{e.title}</b></Link>{e.subtitle && <div className="muted small">{e.subtitle}</div>}</td>
                  <td>{e.question_count}</td>
                  <td>{e.duration_minutes} min</td>
                  <td>{e.published ? <span className="badge right">Published</span> : <span className="badge skip">Draft</span>}</td>
                  <td>{n}</td>
                  <td className="muted small">{fmtDate(e.created_at)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h2>Recent results</h2>
      {attempts.length === 0 ? <div className="card muted">No attempts yet.</div> : (
        <div className="table-wrap card">
          <table>
            <thead><tr><th>Student</th><th>Exam</th><th>Score</th><th>✓ / ✗ / —</th><th>Time taken</th><th>Submitted</th><th></th></tr></thead>
            <tbody>
              {attempts.map((a) => {
                const ex = examById[a.exam_id];
                const p = people[a.student_id];
                return (
                  <tr key={a.id}>
                    <td>{p?.full_name || p?.username}</td>
                    <td>{ex?.title}</td>
                    <td><b>{a.submitted_at ? fmtScore(a.score) : '—'}</b>{ex && a.submitted_at ? ` / ${ex.question_count * Number(ex.mark_correct)}` : ''}</td>
                    <td>{a.submitted_at ? `${a.correct_count} / ${a.wrong_count} / ${a.skipped_count}` : <span className="badge warn">In progress</span>}</td>
                    <td>{fmtDuration(a.started_at, a.submitted_at)}</td>
                    <td className="muted small">{fmtDate(a.submitted_at)}{a.auto_submitted ? ' (time up)' : ''}</td>
                    <td>{a.submitted_at && <Link className="btn small" to={`/result/${a.id}`}>View answers</Link>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
