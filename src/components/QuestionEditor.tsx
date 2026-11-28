import { memo, useState } from 'react';
import { OPTION_LABELS } from '../lib/format';

export interface EditableQ {
  key: string;            // stable id (question id or temp)
  idx: number;
  stem: string;
  options: string[];
  correct: number | null;
  src: string;
  explanation: string;
  issues?: string[];
}

// One question in the admin preview: tap an option to mark it correct, or edit text.
export const QuestionEditor = memo(function QuestionEditor({ q, onChange }: {
  q: EditableQ; onChange: (key: string, patch: Partial<EditableQ>) => void;
}) {
  const [editing, setEditing] = useState(false);
  const missing = q.correct == null;
  return (
    <section className={`qcard admin ${missing ? 'missing' : ''} ${q.issues?.length ? 'has-issue' : ''}`}>
      <div className="qhead">
        <span className="qnum">{q.idx}</span>
        {editing
          ? <textarea className="edit-stem" value={q.stem} onChange={(e) => onChange(q.key, { stem: e.target.value })} />
          : <p className="stem">{q.stem}</p>}
        <button className="link" onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit'}</button>
      </div>
      {q.issues?.map((i) => <p key={i} className="issue">⚠ {i}</p>)}
      <div className="options">
        {q.options.map((opt, i) => editing ? (
          <div key={i} className="opt-edit">
            <span className="olabel">{OPTION_LABELS[i]}</span>
            <input value={opt} onChange={(e) => {
              const options = [...q.options]; options[i] = e.target.value; onChange(q.key, { options });
            }} />
          </div>
        ) : (
          <button key={i} className={`opt ${q.correct === i ? 'correct' : ''}`}
            onClick={() => onChange(q.key, { correct: q.correct === i ? null : i })}>
            <span className="olabel">{OPTION_LABELS[i]}</span><span className="otext">{opt}</span>
            {q.correct === i && <span className="tag">✓ correct</span>}
          </button>
        ))}
      </div>
      {editing && <>
        <label className="small">Explanation (optional)
          <input value={q.explanation} onChange={(e) => onChange(q.key, { explanation: e.target.value })} /></label>
        <label className="small">Source / page ref
          <input value={q.src} onChange={(e) => onChange(q.key, { src: e.target.value })} /></label>
      </>}
      {!editing && missing && <p className="issue">Tap the correct option to set the answer.</p>}
      {!editing && q.src && <p className="muted small">📖 {q.src}</p>}
    </section>
  );
});
