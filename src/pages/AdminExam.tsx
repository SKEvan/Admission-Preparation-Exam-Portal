import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase, rpc, type Exam, type Attempt, type Profile } from '../lib/supabase';
import { fmtDate, fmtDuration, fmtScore } from '../lib/format';
import { QuestionEditor, type EditableQ } from '../components/QuestionEditor';

interface Stat { idx: number; stem: string; attempts: number; wrong: number; skipped: number }

export default function AdminExam() {
  const { examId } = useParams();
  const nav = useNavigate();
  const [exam, setExam] = useState<Exam | null>(null);
  const [form, setForm] = useState({ title: '', subtitle: '', duration_minutes: 60, mark_wrong: 0.25 });
  const [students, setStudents] = useState<Profile[]>([]);
  const [assigned, setAssigned] = useState<Set<string>>(new Set());
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [stats, setStats] = useState<Stat[]>([]);
  const [qs, setQs] = useState<EditableQ[] | null>(null);
  const [dirty, setDirty] = useState(false);
  const [showQs, setShowQs] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try {
      await rpc('finalize_expired');
      const [ex, st, as, at] = await Promise.all([
        supabase.from('exams').select('*').eq('id', examId).single(),
        supabase.from('profiles').select('*').eq('role', 'student').order('full_name'),
        supabase.from('exam_assignments').select('student_id').eq('exam_id', examId),
        supabase.from('attempts').select('*').eq('exam_id', examId).order('started_at', { ascending: false }),
      ]);
      const e = ex.error || st.error || as.error || at.error; if (e) throw new Error(e.message);
      const x = ex.data as Exam;
      setExam(x);
      setForm({ title: x.title, subtitle: x.subtitle, duration_minutes: x.duration_minutes, mark_wrong: Number(x.mark_wrong) });
      setStudents(st.data as Profile[]);
      setAssigned(new Set((as.data ?? []).map((r) => r.student_id)));
      setAttempts(at.data as Attempt[]);
      setStats(await rpc<Stat[]>('question_stats', { p_exam: examId }));
    } catch (e) { setErr(String(e)); }
  }, [examId]);

  useEffect(() => { void load(); }, [load]);

  async function loadQuestions() {
    const [q, k] = await Promise.all([
      supabase.from('questions').select('*').eq('exam_id', examId).order('idx'),
      supabase.from('answer_keys').select('*').in('question_id',
        (await supabase.from('questions').select('id').eq('exam_id', examId)).data?.map((r) => r.id) ?? []),
    ]);
    const keys = new Map((k.data ?? []).map((r) => [r.question_id, r]));
    setQs((q.data ?? []).map((r) => ({
      key: r.id, idx: r.idx, stem: r.stem, options: r.options, src: r.src,
      correct: keys.get(r.id)?.correct ?? null, explanation: keys.get(r.id)?.explanation ?? '',
    })));
    setShowQs(true);
  }

  const change = useCallback((key: string, patch: Partial<EditableQ>) => {
    setQs((prev) => prev && prev.map((q) => (q.key === key ? { ...q, ...patch } : q)));
    setDirty(true);
  }, []);

  const missing = useMemo(() => qs?.filter((q) => q.correct == null).length ?? null, [qs]);

  async function saveQuestions() {
    if (!qs) return;
    setErr(''); setMsg('Saving…');
    try {
      const { error: e1 } = await supabase.from('questions').upsert(
        qs.map((q) => ({ id: q.key, exam_id: examId, idx: q.idx, stem: q.stem, options: q.options, src: q.src })));
      if (e1) throw e1;
      const withKey = qs.filter((q) => q.correct != null);
      if (withKey.length) {
        const { error } = await supabase.from('answer_keys').upsert(
          withKey.map((q) => ({ question_id: q.key, correct: q.correct, explanation: q.explanation })));
        if (error) throw error;
      }
      const noKey = qs.filter((q) => q.correct == null).map((q) => q.key);
      if (noKey.length) await supabase.from('answer_keys').delete().in('question_id', noKey);
      await rpc('rescore_exam', { p_exam: examId });
      setDirty(false); setMsg('Saved. Scores of finished attempts were recalculated.');
      void load();
    } catch (e) { setErr((e as { message?: string }).message ?? String(e)); setMsg(''); }
  }

  async function saveSettings() {
    const { error } = await supabase.from('exams').update(form).eq('id', examId);
    if (error) setErr(error.message); else { setMsg('Settings saved.'); await rpc('rescore_exam', { p_exam: examId }); void load(); }
  }

  async function togglePublish() {
    if (!exam) return;
    if (!exam.published) {
      const { data: ids } = await supabase.from('questions').select('id').eq('exam_id', examId);
      const { count } = await supabase.from('answer_keys').select('question_id', { count: 'exact', head: true })
        .in('question_id', (ids ?? []).map((r) => r.id));
      if ((count ?? 0) < exam.question_count) {
        setErr(`${exam.question_count - (count ?? 0)} question(s) have no correct answer. Open “Questions & answer key” and set them first.`);
        return;
      }
    }
    const { error } = await supabase.from('exams').update({ published: !exam.published }).eq('id', examId);
    if (error) setErr(error.message); else void load();
  }

  async function toggleAssign(sid: string, on: boolean) {
    const q = on
      ? supabase.from('exam_assignments').insert({ exam_id: examId, student_id: sid })
      : supabase.from('exam_assignments').delete().eq('exam_id', examId).eq('student_id', sid);
    const { error } = await q;
    if (error) { setErr(`Could not ${on ? 'assign' : 'unassign'}: ${error.message}`); return; }
    setErr('');
    const { data } = await supabase.from('exam_assignments').select('student_id').eq('exam_id', examId);
    setAssigned(new Set((data ?? []).map((r) => r.student_id)));
    setMsg(on ? 'Student assigned — the exam now shows on their home screen.' : 'Student removed from this exam.');
  }

  async function resetAttempt(a: Attempt) {
    if (!confirm('Delete this attempt? The student will be able to take the exam again from the start.')) return;
    const { error } = await supabase.from('attempts').delete().eq('id', a.id);
    if (error) setErr(error.message); else void load();
  }

  async function deleteExam() {
    if (!confirm('Delete this exam, its questions and ALL results? This cannot be undone.')) return;
    const { error } = await supabase.from('exams').delete().eq('id', examId);
    if (error) setErr(error.message); else nav('/');
  }

  if (err && !exam) return <p className="error">{err}</p>;
  if (!exam) return <div className="spinner" />;
  const byId = Object.fromEntries(students.map((s) => [s.id, s]));
  const total = exam.question_count * Number(exam.mark_correct);
  const hardest = [...stats].filter((s) => s.attempts > 0).sort((a, b) => b.wrong - a.wrong).slice(0, 15);

  return (
    <>
      <div className="row between wrap">
        <div>
          <Link to="/" className="muted small">← All exams</Link>
          <h2>{exam.title}</h2>
          <p className="muted">{exam.question_count} questions · {exam.duration_minutes} min · −{Number(exam.mark_wrong)} per wrong</p>
        </div>
        <div className="row">
          {exam.published ? <span className="badge right">Published</span> : <span className="badge skip">Draft</span>}
          <button className={`btn ${exam.published ? '' : 'primary'}`} onClick={togglePublish}>{exam.published ? 'Unpublish' : 'Publish'}</button>
        </div>
      </div>
      {err && <p className="error">{err}</p>}
      {msg && <p className="ok-text">{msg}</p>}

      <h3>Results</h3>
      {attempts.length === 0 ? <div className="card muted">Nobody has started this exam yet.</div> : (
        <div className="table-wrap card">
          <table>
            <thead><tr><th>Student</th><th>Score</th><th>Correct</th><th>Wrong</th><th>Skipped</th><th>Time taken</th><th>Submitted</th><th></th></tr></thead>
            <tbody>
              {attempts.map((a) => (
                <tr key={a.id}>
                  <td>{byId[a.student_id]?.full_name || byId[a.student_id]?.username || '—'}</td>
                  <td><b>{a.submitted_at ? fmtScore(a.score) : '—'}</b> / {total}</td>
                  <td>{a.correct_count ?? '—'}</td><td>{a.wrong_count ?? '—'}</td><td>{a.skipped_count ?? '—'}</td>
                  <td>{a.submitted_at ? fmtDuration(a.started_at, a.submitted_at) : <span className="badge warn">In progress</span>}</td>
                  <td className="muted small">{fmtDate(a.submitted_at)}{a.auto_submitted ? ' (time up)' : ''}</td>
                  <td className="row">
                    {a.submitted_at && <Link className="btn small" to={`/result/${a.id}`}>View answers</Link>}
                    <button className="btn small ghost" onClick={() => resetAttempt(a)}>Reset</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hardest.length > 0 && <>
        <h3>Most missed questions</h3>
        <div className="table-wrap card">
          <table>
            <thead><tr><th>#</th><th>Question</th><th>Wrong</th><th>Skipped</th></tr></thead>
            <tbody>{hardest.map((s) => (
              <tr key={s.idx}><td>{s.idx}</td><td>{s.stem}</td><td className="error-text">{s.wrong}/{s.attempts}</td><td>{s.skipped}/{s.attempts}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </>}

      <h3>Who can take it</h3>
      <div className="card chips">
        {students.length === 0 && <span className="muted">No students yet. <Link to="/admin/students">Add one</Link>.</span>}
        {students.map((s) => (
          <label key={s.id} className="check">
            <input type="checkbox" checked={assigned.has(s.id)} onChange={(e) => toggleAssign(s.id, e.target.checked)} /> {s.full_name || s.username}
          </label>
        ))}
      </div>

      <h3>Settings</h3>
      <div className="card form-grid">
        <label className="span2">Title<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
        <label className="span2">Subtitle<input value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} /></label>
        <label>Time (minutes)<input type="number" min={1} value={form.duration_minutes} onChange={(e) => setForm({ ...form, duration_minutes: Number(e.target.value) })} /></label>
        <label>Deduct per wrong<input type="number" step={0.05} min={0} value={form.mark_wrong} onChange={(e) => setForm({ ...form, mark_wrong: Number(e.target.value) })} /></label>
        <div className="span2 row"><button className="btn" onClick={saveSettings}>Save settings</button>
          <span className="muted small">Changing time only affects attempts that haven't started.</span></div>
      </div>

      <h3>Questions & answer key</h3>
      {!showQs ? <button className="btn" onClick={loadQuestions}>Open questions & answer key</button> : <>
        <div className={`card ${missing ? 'warn-box' : 'ok-box'}`}>
          {missing ? <><b className="error-text">{missing}</b> question(s) still need a correct answer — tap the right option.</> : 'All questions have answers.'}
          <span className="muted small"> Fixing an answer re-scores finished attempts automatically.</span>
        </div>
        {qs?.map((q) => <QuestionEditor key={q.key} q={q} onChange={change} />)}
        <div className="save-bar">
          <button className="btn primary" onClick={saveQuestions} disabled={!dirty}>Save changes</button>
        </div>
      </>}

      <h3>Danger zone</h3>
      <button className="btn danger" onClick={deleteExam}>Delete exam</button>
    </>
  );
}
