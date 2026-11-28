import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, rpc, type Exam, type Attempt } from '../lib/supabase';
import { bn, fmtScore, fmtDate } from '../lib/format';

export default function StudentHome() {
  const [exams, setExams] = useState<Exam[] | null>(null);
  const [attempts, setAttempts] = useState<Record<string, Attempt>>({});
  const [err, setErr] = useState('');

  useEffect(() => {
    (async () => {
      try {
        await rpc('finalize_expired');
        const [{ data: ex, error: e1 }, { data: at, error: e2 }] = await Promise.all([
          supabase.from('exams').select('*').order('created_at', { ascending: false }),
          supabase.from('attempts').select('*'),
        ]);
        if (e1 || e2) throw new Error((e1 || e2)!.message);
        setExams(ex as Exam[]);
        setAttempts(Object.fromEntries((at as Attempt[]).map((a) => [a.exam_id, a])));
      } catch (e) { setErr(String(e)); }
    })();
  }, []);

  if (err) return <p className="error">{err}</p>;
  if (!exams) return <div className="spinner" />;

  return (
    <>
      <h2>আমার পরীক্ষা</h2>
      {exams.length === 0 && <div className="card muted">এখনো কোনো পরীক্ষা দেওয়া হয়নি।</div>}
      <div className="exam-grid">
        {exams.map((e) => {
          const a = attempts[e.id];
          const total = e.question_count * Number(e.mark_correct);
          return (
            <div key={e.id} className="card exam-card">
              <h3>{e.title}</h3>
              {e.subtitle && <p className="muted small">{e.subtitle}</p>}
              <div className="chips">
                <span className="chip">{bn(e.question_count)}টি প্রশ্ন</span>
                <span className="chip">{bn(e.duration_minutes)} মিনিট</span>
                <span className="chip">ভুলে −{bn(Number(e.mark_wrong))}</span>
              </div>
              {!a && <Link className="btn primary big" to={`/exam/${e.id}`}>পরীক্ষা শুরু করুন</Link>}
              {a && !a.submitted_at && <Link className="btn warn big" to={`/exam/${e.id}`}>চালিয়ে যান</Link>}
              {a?.submitted_at && <>
                <p className="score-line">প্রাপ্ত নম্বর: <b>{fmtScore(a.score)}</b> / {bn(total)}</p>
                <p className="muted small">জমা: {fmtDate(a.submitted_at)}</p>
                <Link className="btn big" to={`/result/${a.id}`}>ফলাফল ও ভুল উত্তর দেখুন</Link>
              </>}
            </div>
          );
        })}
      </div>
    </>
  );
}
