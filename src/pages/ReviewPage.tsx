import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { rpc, type Review, type ReviewItem } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { bn, fmtScore, fmtDuration, fmtDate, OPTION_LABELS } from '../lib/format';

type Filter = 'wrong' | 'all' | 'right' | 'skip';
const status = (it: ReviewItem) =>
  it.choice == null ? 'skip' : it.choice === it.correct ? 'right' : 'wrong';

export default function ReviewPage() {
  const { attemptId } = useParams();
  const { profile } = useAuth();
  const [data, setData] = useState<Review | null>(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState<Filter>('wrong');

  useEffect(() => {
    rpc<Review>('get_review', { p_attempt: attemptId }).then(setData).catch((e) => setErr(String(e.message ?? e)));
  }, [attemptId]);

  const counts = useMemo(() => {
    const c = { right: 0, wrong: 0, skip: 0 };
    data?.items.forEach((it) => { c[status(it)]++; });
    return c;
  }, [data]);

  if (err) return <p className="error">{err}</p>;
  if (!data) return <div className="spinner" />;

  const { attempt: a, exam: e, items } = data;
  const total = items.length * Number(e.mark_correct);
  const pct = total ? Math.max(0, Number(a.score ?? 0)) / total : 0;
  const shown = items.filter((it) => filter === 'all' || status(it) === filter);
  const isAdmin = profile?.role === 'admin';

  return (
    <>
      <div className="row between wrap">
        <div>
          <h2>{e.title}</h2>
          {isAdmin && <p className="muted">Student: <b>{data.student.full_name || data.student.username}</b> ({data.student.username})</p>}
        </div>
        <Link className="btn" to={isAdmin ? `/admin/exam/${e.id}` : '/'}>← ফিরে যান</Link>
      </div>

      <div className="card result-summary">
        <div className="big-score">
          <div className="ring" style={{ ['--p' as string]: pct }}>
            <span>{fmtScore(a.score)}</span><small>/ {bn(total)}</small>
          </div>
        </div>
        <div className="stat-grid">
          <div className="stat right"><b>{bn(counts.right)}</b><span>সঠিক (+{fmtScore(counts.right * Number(e.mark_correct))})</span></div>
          <div className="stat wrong"><b>{bn(counts.wrong)}</b><span>ভুল (−{fmtScore(counts.wrong * Number(e.mark_wrong))})</span></div>
          <div className="stat skip"><b>{bn(counts.skip)}</b><span>উত্তর দেওয়া হয়নি</span></div>
          <div className="stat"><b>{fmtDuration(a.started_at, a.submitted_at)}</b><span>সময় লেগেছে{a.auto_submitted ? ' (সময় শেষে জমা)' : ''}</span></div>
        </div>
        <p className="muted small">জমা: {fmtDate(a.submitted_at)} · নির্ভুলতা: {bn(counts.right + counts.wrong ? Math.round((counts.right / (counts.right + counts.wrong)) * 100) : 0)}%</p>
      </div>

      <div className="tabs sticky-tabs">
        <button className={filter === 'wrong' ? 'on' : ''} onClick={() => setFilter('wrong')}>ভুল ({bn(counts.wrong)})</button>
        <button className={filter === 'skip' ? 'on' : ''} onClick={() => setFilter('skip')}>বাদ ({bn(counts.skip)})</button>
        <button className={filter === 'right' ? 'on' : ''} onClick={() => setFilter('right')}>সঠিক ({bn(counts.right)})</button>
        <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>সব ({bn(items.length)})</button>
      </div>

      {shown.length === 0 && <div className="card muted">এখানে কিছু নেই।</div>}
      {shown.map((it) => <ReviewCard key={it.idx} it={it} />)}
    </>
  );
}

function ReviewCard({ it }: { it: ReviewItem }) {
  const st = status(it);
  return (
    <section className={`qcard review ${st}`}>
      <div className="qhead">
        <span className="qnum">{bn(it.idx)}</span>
        <p className="stem">{it.stem}</p>
        <span className={`badge ${st}`}>{st === 'right' ? '✓ সঠিক' : st === 'wrong' ? '✗ ভুল' : '— বাদ'}</span>
      </div>
      <div className="options">
        {it.options.map((opt, i) => {
          const cls = i === it.correct ? 'correct' : i === it.choice ? 'chosen-wrong' : '';
          return (
            <div key={i} className={`opt static ${cls}`}>
              <span className="olabel">{OPTION_LABELS[i]}</span><span className="otext">{opt}</span>
              {i === it.choice && <span className="tag">তোমার উত্তর</span>}
              {i === it.correct && i !== it.choice && <span className="tag">সঠিক উত্তর</span>}
            </div>
          );
        })}
      </div>
      {(it.explanation || it.src) && (
        <div className="explain">
          {it.explanation && <p>💡 {it.explanation}</p>}
          {it.src && <p className="muted small">📖 সূত্র: {it.src}</p>}
        </div>
      )}
    </section>
  );
}
