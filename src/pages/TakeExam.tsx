import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase, rpc, type Attempt, type Exam, type Question } from '../lib/supabase';
import { bn, fmtClock, OPTION_LABELS } from '../lib/format';

type Ans = { choice: number | null; flagged: boolean };
type SaveState = 'saved' | 'saving' | 'offline';

const backupKey = (attemptId: string) => `exam-pending:${attemptId}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function TakeExam() {
  const { examId } = useParams();
  const nav = useNavigate();
  const [phase, setPhase] = useState<'loading' | 'intro' | 'running' | 'submitting' | 'error'>('loading');
  const [error, setError] = useState('');
  const [exam, setExam] = useState<Exam | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<string, Ans>>({});
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [showPalette, setShowPalette] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [paletteFilter, setPaletteFilter] = useState<'all' | 'blank' | 'flag'>('all');

  const pending = useRef(new Map<string, Ans>());
  const flushing = useRef(false);
  const attemptRef = useRef<Attempt | null>(null);
  const finished = useRef(false);

  // ---------- load ----------
  useEffect(() => {
    (async () => {
      try {
        const { data: ex, error: e1 } = await supabase.from('exams').select('*').eq('id', examId).single();
        if (e1 || !ex) throw new Error('পরীক্ষাটি পাওয়া যায়নি।');
        setExam(ex as Exam);
        const { data: at } = await supabase.from('attempts').select('*').eq('exam_id', examId).maybeSingle();
        if (at?.submitted_at) { nav(`/result/${at.id}`, { replace: true }); return; }
        if (at) await begin(); else setPhase('intro');
      } catch (e) { setError(e instanceof Error ? e.message : String(e)); setPhase('error'); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId]);

  async function begin() {
    setPhase('loading');
    try {
      const res = await rpc<{ attempt: Attempt; server_now: string }>('start_attempt', { p_exam: examId });
      const att = res.attempt;
      if (att.submitted_at) { nav(`/result/${att.id}`, { replace: true }); return; }
      setOffset(new Date(res.server_now).getTime() - Date.now());
      const [{ data: qs, error: e1 }, { data: rs, error: e2 }] = await Promise.all([
        supabase.from('questions').select('id,exam_id,idx,stem,options,src').eq('exam_id', examId).order('idx'),
        supabase.from('responses').select('question_id,choice,flagged').eq('attempt_id', att.id),
      ]);
      if (e1 || e2) throw new Error((e1 || e2)!.message);
      const map: Record<string, Ans> = {};
      for (const r of rs ?? []) map[r.question_id] = { choice: r.choice, flagged: r.flagged };
      // Restore answers that were not yet saved (e.g. tablet went offline).
      try {
        const local = JSON.parse(localStorage.getItem(backupKey(att.id)) || '{}') as Record<string, Ans>;
        for (const [qid, v] of Object.entries(local)) { map[qid] = v; pending.current.set(qid, v); }
      } catch { /* ignore */ }
      attemptRef.current = att;
      setAttempt(att);
      setQuestions(qs as Question[]);
      setAnswers(map);
      setPhase('running');
      if (pending.current.size) void flush();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setPhase('error'); }
  }

  // ---------- saving ----------
  const persistPending = () => {
    const att = attemptRef.current; if (!att) return;
    try { localStorage.setItem(backupKey(att.id), JSON.stringify(Object.fromEntries(pending.current))); } catch { /* ignore */ }
  };

  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      while (pending.current.size && attemptRef.current) {
        setSaveState('saving');
        const [qid, val] = pending.current.entries().next().value as [string, Ans];
        try {
          await rpc('save_response', { p_attempt: attemptRef.current.id, p_question: qid, p_choice: val.choice, p_flagged: val.flagged });
          if (pending.current.get(qid) === val) pending.current.delete(qid);
          persistPending();
        } catch (e) {
          const msg = e instanceof Error ? e.message : '';
          if (/Time is over|Already submitted/.test(msg)) { pending.current.clear(); persistPending(); break; }
          setSaveState('offline');
          await wait(3000);
        }
      }
    } finally {
      flushing.current = false;
      setSaveState(pending.current.size ? 'offline' : 'saved');
    }
  }, []);

  useEffect(() => {
    const retry = () => void flush();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [flush]);

  const update = useCallback((qid: string, patch: Partial<Ans>) => {
    if (finished.current) return;
    setAnswers((prev) => {
      const base: Ans = prev[qid] ?? { choice: null, flagged: false };
      const next: Ans = { ...base, ...patch };
      pending.current.set(qid, next);
      persistPending();
      queueMicrotask(() => void flush());
      return { ...prev, [qid]: next };
    });
  }, [flush]);

  // ---------- timer ----------
  useEffect(() => {
    if (phase !== 'running') return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [phase]);

  const remaining = attempt ? new Date(attempt.deadline).getTime() - (now + offset) : 0;

  const finish = useCallback(async (auto: boolean) => {
    if (finished.current || !attemptRef.current) return;
    finished.current = true;
    setConfirmSubmit(false); setShowPalette(false);
    setPhase('submitting');
    const att = attemptRef.current;
    // Give pending saves up to 10 s to reach the server.
    const until = Date.now() + 10000;
    void flush();
    while (pending.current.size && Date.now() < until) await wait(300);
    for (let i = 0; i < 5; i++) {
      try {
        await rpc('submit_attempt', { p_attempt: att.id, p_auto: auto });
        try { localStorage.removeItem(backupKey(att.id)); } catch { /* ignore */ }
        nav(`/result/${att.id}`, { replace: true });
        return;
      } catch { await wait(2000); }
    }
    setError('জমা দেওয়া যায়নি — ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।');
    finished.current = false;
    setPhase('running');
  }, [flush, nav]);

  useEffect(() => {
    if (phase === 'running' && attempt && remaining <= 0) void finish(true);
  }, [phase, attempt, remaining, finish]);

  useEffect(() => {
    if (phase !== 'running') return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [phase]);

  // ---------- derived ----------
  const answeredCount = useMemo(
    () => questions.filter((q) => answers[q.id]?.choice != null).length, [questions, answers]);
  const flaggedCount = useMemo(
    () => questions.filter((q) => answers[q.id]?.flagged).length, [questions, answers]);

  const jump = (idx: number) => {
    setShowPalette(false);
    document.getElementById(`q-${idx}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ---------- render ----------
  if (phase === 'error') return <div className="center-page"><div className="card narrow">
    <p className="error">{error}</p><Link className="btn" to="/">ফিরে যান</Link></div></div>;
  if (phase === 'loading' || !exam) return <div className="center-page"><div className="spinner" /></div>;

  if (phase === 'intro') {
    return (
      <div className="center-page">
        <div className="card narrow intro">
          <h2>{exam.title}</h2>
          {exam.subtitle && <p className="muted">{exam.subtitle}</p>}
          <ul className="rules">
            <li>মোট প্রশ্ন: <b>{bn(exam.question_count)}টি</b></li>
            <li>সময়: <b>{bn(exam.duration_minutes)} মিনিট</b> — সময় শেষ হলে স্বয়ংক্রিয়ভাবে জমা হবে</li>
            <li>প্রতিটি সঠিক উত্তরে <b>+{bn(Number(exam.mark_correct))}</b>, প্রতিটি ভুল উত্তরে <b>−{bn(Number(exam.mark_wrong))}</b></li>
            <li>উত্তর না দিলে নম্বর কাটা যাবে না</li>
            <li>পরীক্ষা একবারই দেওয়া যাবে। শুরু করলে সময় চলতে থাকবে।</li>
          </ul>
          <div className="row">
            <Link className="btn big" to="/">ফিরে যান</Link>
            <button className="btn primary big" onClick={begin}>শুরু করুন</button>
          </div>
        </div>
      </div>
    );
  }

  const low = remaining < 5 * 60 * 1000;
  const blank = questions.length - answeredCount;

  return (
    <div className="exam-page">
      <header className="exam-bar">
        <div className="exam-title">{exam.title}</div>
        <div className={`timer ${low ? 'low' : ''}`} aria-live="polite">⏱ {fmtClock(remaining)}</div>
        <div className="progress-text">উত্তর: <b>{bn(answeredCount)}</b>/{bn(questions.length)}</div>
        <span className={`save ${saveState}`}>
          {saveState === 'saved' ? '✓ সংরক্ষিত' : saveState === 'saving' ? 'সংরক্ষণ হচ্ছে…' : '⚠ অফলাইন — পরে সংরক্ষণ হবে'}
        </span>
        <button className="btn" onClick={() => setShowPalette(true)}>প্রশ্ন তালিকা</button>
        <button className="btn primary" onClick={() => setConfirmSubmit(true)} disabled={phase !== 'running'}>জমা দিন</button>
        <div className="progress"><div style={{ width: `${(answeredCount / Math.max(1, questions.length)) * 100}%` }} /></div>
      </header>

      {error && <p className="error banner">{error}</p>}

      <main className="questions">
        {questions.map((q) => (
          <QuestionCard key={q.id} q={q} ans={answers[q.id]} onChange={update} />
        ))}
        <div className="end-box">
          <p>সব প্রশ্ন শেষ। উত্তর দেওয়া হয়েছে {bn(answeredCount)}টি, বাকি {bn(blank)}টি।</p>
          <button className="btn primary big" onClick={() => setConfirmSubmit(true)}>জমা দিন</button>
        </div>
      </main>

      {showPalette && (
        <div className="overlay" onClick={() => setShowPalette(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h3>প্রশ্ন তালিকা</h3>
              <button className="btn small ghost" onClick={() => setShowPalette(false)}>✕</button>
            </div>
            <div className="tabs">
              <button className={paletteFilter === 'all' ? 'on' : ''} onClick={() => setPaletteFilter('all')}>সব ({bn(questions.length)})</button>
              <button className={paletteFilter === 'blank' ? 'on' : ''} onClick={() => setPaletteFilter('blank')}>বাকি ({bn(blank)})</button>
              <button className={paletteFilter === 'flag' ? 'on' : ''} onClick={() => setPaletteFilter('flag')}>পরে দেখব ({bn(flaggedCount)})</button>
            </div>
            <div className="palette">
              {questions.filter((q) => {
                const a = answers[q.id];
                if (paletteFilter === 'blank') return a?.choice == null;
                if (paletteFilter === 'flag') return a?.flagged;
                return true;
              }).map((q) => {
                const a = answers[q.id];
                return <button key={q.id} onClick={() => jump(q.idx)}
                  className={`${a?.choice != null ? 'done' : ''} ${a?.flagged ? 'flag' : ''}`}>{bn(q.idx)}</button>;
              })}
            </div>
            <p className="legend muted small"><span className="dot done" /> উত্তর দেওয়া <span className="dot" /> বাকি <span className="dot flag" /> পরে দেখব</p>
          </div>
        </div>
      )}

      {confirmSubmit && (
        <div className="overlay" onClick={() => setConfirmSubmit(false)}>
          <div className="card narrow modal" onClick={(e) => e.stopPropagation()}>
            <h3>জমা দিতে চান?</h3>
            <p>উত্তর দেওয়া: <b>{bn(answeredCount)}</b> · বাকি: <b className={blank ? 'error-text' : ''}>{bn(blank)}</b>{flaggedCount ? <> · পরে দেখব: <b>{bn(flaggedCount)}</b></> : null}</p>
            <p className="muted small">জমা দেওয়ার পর আর উত্তর পরিবর্তন করা যাবে না।</p>
            <div className="row">
              <button className="btn big" onClick={() => setConfirmSubmit(false)}>ফিরে যান</button>
              <button className="btn primary big" onClick={() => finish(false)}>হ্যাঁ, জমা দিন</button>
            </div>
          </div>
        </div>
      )}

      {phase === 'submitting' && (
        <div className="overlay"><div className="card narrow modal center">
          <div className="spinner" /><p>{remaining <= 0 ? 'সময় শেষ! ' : ''}উত্তর জমা হচ্ছে…</p>
        </div></div>
      )}
    </div>
  );
}

const QuestionCard = memo(function QuestionCard({ q, ans, onChange }: {
  q: Question; ans: Ans | undefined; onChange: (qid: string, patch: Partial<Ans>) => void;
}) {
  const choice = ans?.choice ?? null;
  return (
    <section id={`q-${q.idx}`} className={`qcard ${choice != null ? 'answered' : ''} ${ans?.flagged ? 'flagged' : ''}`}>
      <div className="qhead">
        <span className="qnum">{bn(q.idx)}</span>
        <p className="stem">{q.stem}</p>
      </div>
      <div className="options">
        {q.options.map((opt, i) => (
          <button key={i} className={`opt ${choice === i ? 'selected' : ''}`}
            onClick={() => onChange(q.id, { choice: i })} aria-pressed={choice === i}>
            <span className="olabel">{OPTION_LABELS[i]}</span><span className="otext">{opt}</span>
          </button>
        ))}
      </div>
      <div className="qtools">
        <button className={`link ${ans?.flagged ? 'on' : ''}`} onClick={() => onChange(q.id, { flagged: !ans?.flagged })}>
          {ans?.flagged ? '★ পরে দেখব' : '☆ পরে দেখব'}
        </button>
        {choice != null && <button className="link" onClick={() => onChange(q.id, { choice: null })}>উত্তর মুছুন</button>}
      </div>
    </section>
  );
});
