import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, type Profile } from '../lib/supabase';
import { parseQuestions } from '../lib/parser';
import { QuestionEditor, type EditableQ } from '../components/QuestionEditor';

// Shuffle option order so correct answers are spread evenly over A/B/C/D.
function shuffleAll(list: EditableQ[]): EditableQ[] {
  const rand = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const targets = rand(list.map((_, i) => i % 4));
  return list.map((q, qi) => {
    const n = q.options.length;
    const order = rand([...Array(n).keys()]);          // order[newPos] = oldIndex
    if (q.correct != null && n === 4) {
      const t = targets[qi], cur = order.indexOf(q.correct);
      [order[t], order[cur]] = [order[cur], order[t]];
    }
    return { ...q, options: order.map((i) => q.options[i]), correct: q.correct == null ? null : order.indexOf(q.correct) };
  });
}

export default function AdminNewExam() {
  const nav = useNavigate();
  const [raw, setRaw] = useState('');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [duration, setDuration] = useState(60);
  const [markWrong, setMarkWrong] = useState(0.25);
  const [qs, setQs] = useState<EditableQ[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [students, setStudents] = useState<Profile[]>([]);
  const [assigned, setAssigned] = useState<Set<string>>(new Set());
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [keyText, setKeyText] = useState('');
  const [shuffle, setShuffle] = useState(true);

  useEffect(() => {
    supabase.from('profiles').select('*').eq('role', 'student').order('full_name').then(({ data }) => {
      const list = (data ?? []) as Profile[];
      setStudents(list);
      setAssigned(new Set(list.map((s) => s.id)));   // assign to everyone by default
    });
  }, []);

  function parse() {
    const r = parseQuestions(raw);
    setQs(r.questions.map((q, i) => ({
      key: `t${i}`, idx: i + 1, stem: q.stem, options: q.options, correct: q.correct,
      src: q.src, explanation: q.explanation, issues: q.issues,
    })));
    setWarnings(r.warnings);
    if (!title) setTitle(r.title);
    if (!subtitle) setSubtitle(r.subtitle);
  }

  // Apply a separately pasted answer key ("[ANS] ১:A | ২:B ..." or "1-A 2-C ...")
  function applyKey() {
    if (!qs) return;
    const fake = qs.map((q) => `${q.idx}. x A) a B) b C) c D) d E) e`).join('\n') + '\nAnswer key: ' + keyText.replace(/^\s*\[ANS\]/i, '');
    const parsed = parseQuestions(fake);
    let n = 0;
    setQs(qs.map((q, i) => {
      const c = parsed.questions[i]?.correct;
      if (c != null && c < q.options.length) { n++; return { ...q, correct: c }; }
      return q;
    }));
    setErr(n ? '' : 'Could not read any answers from that key.');
  }

  const change = useCallback((key: string, patch: Partial<EditableQ>) => {
    setQs((prev) => prev && prev.map((q) => (q.key === key ? { ...q, ...patch } : q)));
  }, []);

  const missing = useMemo(() => qs?.filter((q) => q.correct == null).length ?? 0, [qs]);
  const problems = useMemo(() => qs?.filter((q) => q.issues?.length || q.options.length < 2).length ?? 0, [qs]);

  async function save(publish: boolean) {
    if (!qs?.length) return;
    const final = shuffle ? shuffleAll(qs) : qs;
    if (!title.trim()) { setErr('Give the exam a title.'); return; }
    if (publish && missing) { setErr(`${missing} question(s) have no correct answer yet. Set them or save as draft.`); return; }
    setBusy(true); setErr('');
    try {
      const { data: exam, error: e1 } = await supabase.from('exams').insert({
        title: title.trim(), subtitle: subtitle.trim(), duration_minutes: duration,
        mark_wrong: markWrong, question_count: qs.length, published: false,
      }).select().single();
      if (e1) throw e1;
      const { data: inserted, error: e2 } = await supabase.from('questions').insert(
        final.map((q) => ({ exam_id: exam.id, idx: q.idx, stem: q.stem, options: q.options, src: q.src })),
      ).select('id, idx');
      if (e2) throw e2;
      const idByIdx = new Map(inserted!.map((r) => [r.idx, r.id]));
      const keys = final.filter((q) => q.correct != null)
        .map((q) => ({ question_id: idByIdx.get(q.idx), correct: q.correct, explanation: q.explanation }));
      if (keys.length) { const { error } = await supabase.from('answer_keys').insert(keys); if (error) throw error; }
      if (assigned.size) {
        const { error } = await supabase.from('exam_assignments').insert(
          [...assigned].map((sid) => ({ exam_id: exam.id, student_id: sid })));
        if (error) throw error;
      }
      if (publish) { const { error } = await supabase.from('exams').update({ published: true }).eq('id', exam.id); if (error) throw error; }
      nav(`/admin/exam/${exam.id}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : (e as { message?: string }).message ?? String(e));
    } finally { setBusy(false); }
  }

  return (
    <>
      <h2>New exam</h2>
      <div className="card form-grid">
        <label className="span2">Paste questions from NotebookLM
          <textarea className="paste" value={raw} onChange={(e) => setRaw(e.target.value)}
            placeholder={'১। প্রশ্ন... A) ... B) ... C) ... D) ...\n২। ...\n\n[SRC] ১:... | ২:...\n[ANS] ১:A | ২:C | ...'} />
        </label>
        <div className="span2 row">
          <button className="btn primary" onClick={parse} disabled={!raw.trim()}>Read questions →</button>
          {qs && <span className="muted">{qs.length} questions found</span>}
        </div>
      </div>

      {qs && <>
        <div className="card form-grid">
          <label className="span2">Title<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="span2">Subtitle<input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} /></label>
          <label>Time (minutes)<input type="number" min={1} max={600} value={duration} onChange={(e) => setDuration(Number(e.target.value))} /></label>
          <label>Deduct per wrong answer<input type="number" step={0.05} min={0} value={markWrong} onChange={(e) => setMarkWrong(Number(e.target.value))} /></label>
          <div className="span2">
            <div className="label-text">Who can take it</div>
            {students.length === 0 && <p className="muted small">No students yet — add them under Students. You can assign later too.</p>}
            <div className="chips">
              {students.map((s) => (
                <label key={s.id} className="check">
                  <input type="checkbox" checked={assigned.has(s.id)} onChange={(e) => {
                    const n = new Set(assigned); if (e.target.checked) n.add(s.id); else n.delete(s.id); setAssigned(n);
                  }} /> {s.full_name || s.username}
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className={`card ${missing ? 'warn-box' : 'ok-box'}`}>
          <b>{qs.length}</b> questions · <b>{qs.length - missing}</b> with answers · <b className={missing ? 'error-text' : ''}>{missing}</b> missing answers
          {problems > 0 && <> · <b className="error-text">{problems}</b> need checking</>}
          {warnings.map((w) => <p key={w} className="issue">⚠ {w}</p>)}
          {missing > 0 && <div className="key-paste">
            <p className="small">Paste an answer key (e.g. <code>[ANS] ১:A | ২:C | ৩:B</code> or <code>1-A 2-C 3-B</code>), or tap the correct option on each question below.</p>
            <div className="row">
              <input value={keyText} onChange={(e) => setKeyText(e.target.value)} placeholder="[ANS] ১:A | ২:C | ..." />
              <button className="btn" onClick={applyKey} disabled={!keyText.trim()}>Apply key</button>
            </div>
          </div>}
          <label className="check"><input type="checkbox" checked={shuffle} onChange={(e) => setShuffle(e.target.checked)} /> Shuffle options when saving (spreads correct answers over A/B/C/D — recommended)</label>
          <label className="check"><input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Show only questions with problems / missing answers</label>
        </div>

        {qs.filter((q) => !onlyProblems || q.correct == null || q.issues?.length).map((q) =>
          <QuestionEditor key={q.key} q={q} onChange={change} />)}

        <div className="save-bar">
          {err && <p className="error">{err}</p>}
          <button className="btn" onClick={() => save(false)} disabled={busy}>Save as draft</button>
          <button className="btn primary" onClick={() => save(true)} disabled={busy || missing > 0}>
            {busy ? 'Saving…' : 'Publish'}
          </button>
        </div>
      </>}
    </>
  );
}
