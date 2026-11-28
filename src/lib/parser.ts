// Parses NotebookLM-style MCQ text (Bangla or English) into questions.
//
// Understood:
//   header lines before the first question  -> title / subtitle
//   "১। stem A) .. B) .. C) .. D) .."          (inline or one option per line)
//   option labels A) a) (A) A. ক) খ) গ) ঘ)
//   [SRC] ১:ref | ২:ref ...                   -> book reference per question
//   [ANS] ১:A | ২:C ...  /  Answer key: 1-A, 2-C  /  উত্তরমালা: ১.ক ২.খ
//   per-question "Answer: B" / "উত্তর: খ" / "Ans: c"
//   [EXP] ১:text | ২:text  or per-question "Explanation: ..." / "ব্যাখ্যা: ..."
//   [CHECK] and any other [TAG] lines are ignored.

export interface ParsedQuestion {
  number: number;          // number as written in the paste
  stem: string;
  options: string[];
  correct: number | null;  // 0-based, null = unknown
  src: string;
  explanation: string;
  issues: string[];
}

export interface ParseResult {
  title: string;
  subtitle: string;
  questions: ParsedQuestion[];
  warnings: string[];
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export const toAsciiDigits = (s: string) =>
  s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
export const toBanglaDigits = (n: number | string) =>
  String(n).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);

const LETTER_TO_INDEX: Record<string, number> = {
  A: 0, B: 1, C: 2, D: 3, E: 4,
  a: 0, b: 1, c: 2, d: 3, e: 4,
  'ক': 0, 'খ': 1, 'গ': 2, 'ঘ': 3, 'ঙ': 4,
};

function decodeEntities(s: string): string {
  return s
    .replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}

function normalize(raw: string): string {
  return decodeEntities(raw)
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/\\([_*[\]()#>~`|\\-])/g, '$1')   // markdown escapes like R\_max
    .replace(/\*\*(.+?)\*\*/g, '$1')           // bold markers
    .replace(/\s*(\[(?:ANS|SRC|EXP|CHECK)\])/g, '\n$1'); // tags glued onto one line
}

// Parse "১:X | ২:Y" or "1-A, 2-C" or "১.ক ২.খ" style key lists.
function parseKeyList(body: string): Map<number, string> {
  const map = new Map<number, string>();
  if (body.includes('|')) {
    for (const part of body.split('|')) {
      const m = part.match(/^\s*([0-9০-৯]+)\s*[:.)\-–=]\s*([\s\S]*?)\s*$/);
      if (m) map.set(Number(toAsciiDigits(m[1])), m[2]);
    }
  } else {
    const re = /([0-9০-৯]+)\s*[:.)\-–=]\s*([^\s,;]+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(body))) map.set(Number(toAsciiDigits(m[1])), m[2]);
  }
  return map;
}

function letterToIndex(s: string): number | null {
  const t = s.trim().replace(/^[(\[]|[)\].]$/g, '').trim();
  if (t in LETTER_TO_INDEX) return LETTER_TO_INDEX[t];
  const first = t.charAt(0);
  if (t.length > 1 && first in LETTER_TO_INDEX && /^[)\].\s]/.test(t.slice(1))) {
    return LETTER_TO_INDEX[first];
  }
  return null;
}

// Option label: start of text or whitespace, then A) / (A) / A. / ক)
const OPT_SETS = [
  ['A', 'B', 'C', 'D', 'E'],
  ['a', 'b', 'c', 'd', 'e'],
  ['ক', 'খ', 'গ', 'ঘ', 'ঙ'],
];

function labelRegex(letter: string): RegExp {
  // (A) | A) | A. (dot only when followed by a space, to avoid "A.B" in text)
  return new RegExp(`(?:^|\\s)(?:\\(${letter}\\)|${letter}\\)|${letter}\\.(?=\\s))\\s*`, 'g');
}

function splitOptions(text: string): { stem: string; options: string[] } | null {
  for (const set of OPT_SETS) {
    // Find each label in order, each after the previous one.
    const positions: { start: number; end: number }[] = [];
    let from = 0;
    for (const letter of set) {
      const re = labelRegex(letter);
      re.lastIndex = from;
      const m = re.exec(text);
      if (!m) break;
      positions.push({ start: m.index, end: m.index + m[0].length });
      from = m.index + m[0].length;
    }
    if (positions.length >= 2) {
      const stem = text.slice(0, positions[0].start).trim();
      const options = positions.map((p, i) =>
        text.slice(p.end, i + 1 < positions.length ? positions[i + 1].start : undefined).trim());
      return { stem, options };
    }
  }
  return null;
}

const Q_START = /^\s*(?:Q\.?\s*|প্রশ্ন\s*)?([0-9০-৯]{1,3})\s*[।.):]\s*/;
const TAG_LINE = /^\s*\[([A-Z]+)\]\s*([\s\S]*)$/;
const ANSWER_LINE = /^\s*(?:answer|ans|correct answer|উত্তর|সঠিক উত্তর)\s*[:：\-–]\s*(.+)$/i;
const EXPL_LINE = /^\s*(?:explanation|exp|ব্যাখ্যা)\s*[:：\-–]\s*(.+)$/i;
const KEY_HEADER = /^\s*(?:answer\s*key|answers|উত্তরমালা|উত্তর\s*সংকেত)\s*[:：\-–]?\s*(.*)$/i;

export function parseQuestions(raw: string): ParseResult {
  const lines = normalize(raw).split('\n');
  const headerLines: string[] = [];
  const blocks: { number: number; lines: string[] }[] = [];
  const tagMaps: Record<string, Map<number, string>> = {};
  const warnings: string[] = [];
  let inKeyBlock = false;
  let keyBlockText = '';

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const tag = trimmed.match(TAG_LINE);
    if (tag) {
      inKeyBlock = false;
      const name = tag[1];
      if (name === 'SRC' || name === 'ANS' || name === 'EXP') {
        const map = parseKeyList(tag[2]);
        tagMaps[name] = new Map([...(tagMaps[name] ?? []), ...map]);
      }
      continue;
    }

    const keyHeader = trimmed.match(KEY_HEADER);
    if (keyHeader && !Q_START.test(trimmed)) {
      inKeyBlock = true;
      keyBlockText += ' ' + keyHeader[1];
      continue;
    }
    if (inKeyBlock) { keyBlockText += ' ' + trimmed; continue; }

    const q = trimmed.match(Q_START);
    // A new question starts when the number matches, and we're not inside an
    // option list where "1." could be part of text: require stem text after it.
    if (q && trimmed.slice(q[0].length).length > 0) {
      blocks.push({ number: Number(toAsciiDigits(q[1])), lines: [trimmed.slice(q[0].length)] });
      continue;
    }

    if (blocks.length === 0) headerLines.push(trimmed);
    else blocks[blocks.length - 1].lines.push(trimmed);
  }

  if (keyBlockText.trim()) {
    const map = parseKeyList(keyBlockText);
    tagMaps.ANS = new Map([...(tagMaps.ANS ?? []), ...map]);
  }

  // Numbering restarted at 1 → the text was pasted twice / regenerated. Keep the last set.
  const restart = blocks.map((b) => b.number).lastIndexOf(1);
  if (restart > 0) {
    warnings.push(`নম্বর আবার ১ থেকে শুরু হয়েছে — লেখাটি সম্ভবত দুবার পেস্ট হয়েছে। আগের ${toBanglaDigits(restart)}টি প্রশ্ন বাদ দিয়ে শেষ সেটটি রাখা হলো। (Numbering restarted — kept only the last set.)`);
    blocks.splice(0, restart);
  }

  const questions: ParsedQuestion[] = blocks.map((b) => {
    const issues: string[] = [];
    let answerText: string | null = null;
    let explanation = '';
    const body: string[] = [];
    for (const l of b.lines) {
      const a = l.match(ANSWER_LINE);
      if (a) { answerText = a[1]; continue; }
      const e = l.match(EXPL_LINE);
      if (e) { explanation = e[1].trim(); continue; }
      body.push(l);
    }
    const text = body.join('\n');
    const split = splitOptions(text);
    let stem = text.trim();
    let options: string[] = [];
    if (split) { stem = split.stem; options = split.options; }

    if (!split) issues.push('অপশন পাওয়া যায়নি');
    else if (options.length !== 4) issues.push(`${toBanglaDigits(options.length)}টি অপশন পাওয়া গেছে`);
    if (!stem) issues.push('প্রশ্ন খালি');
    if (options.some((o) => !o)) issues.push('একটি অপশন খালি');

    let correct: number | null = null;
    const ansSrc = answerText ?? tagMaps.ANS?.get(b.number) ?? null;
    if (ansSrc != null) {
      correct = letterToIndex(ansSrc);
      if (correct == null) {
        // Maybe the answer is the option text itself.
        const i = options.findIndex((o) => o.trim() === ansSrc.trim());
        if (i >= 0) correct = i;
      }
      if (correct == null || correct >= options.length) {
        issues.push(`উত্তর বোঝা যায়নি: "${ansSrc}"`);
        correct = null;
      }
    }

    return {
      number: b.number,
      stem,
      options,
      correct,
      src: (tagMaps.SRC?.get(b.number) ?? '').trim(),
      explanation: explanation || (tagMaps.EXP?.get(b.number) ?? '').trim(),
      issues,
    };
  });

  // Sequence checks
  const seen = new Set<number>();
  questions.forEach((q, i) => {
    if (seen.has(q.number)) q.issues.push('এই নম্বর আগেও এসেছে');
    seen.add(q.number);
    if (i > 0 && q.number !== questions[i - 1].number + 1 && !seen.has(questions[i - 1].number + 1)) {
      warnings.push(`প্রশ্ন ${toBanglaDigits(questions[i - 1].number)} এর পরে ${toBanglaDigits(q.number)} — মাঝে কিছু বাদ পড়েছে কি?`);
    }
  });
  const withAns = questions.filter((q) => q.correct != null);
  if (withAns.length >= 20) {
    const counts = [0, 0, 0, 0, 0];
    withAns.forEach((q) => counts[q.correct!]++);
    const top = Math.max(...counts);
    if (top / withAns.length > 0.5) {
      const letter = 'ABCDE'[counts.indexOf(top)];
      warnings.push(`${toBanglaDigits(top)}/${toBanglaDigits(withAns.length)}টি প্রশ্নের সঠিক উত্তর ${letter} — "অপশন এলোমেলো করুন" চালু রাখুন। (Most answers are ${letter}; keep "Shuffle options" on.)`);
    }
  }
  if (questions.length > 240) warnings.push(`মোট ${toBanglaDigits(questions.length)}টি প্রশ্ন — সর্বোচ্চ ২৪০টি রাখা ভালো।`);

  const header = headerLines.join(' ').replace(/\s+/g, ' ').trim();
  // "Title — rest" -> split at the first dash
  const dash = header.match(/^(.+?)\s+[—–-]\s+(.+)$/);
  return {
    title: dash ? dash[1].trim() : header,
    subtitle: dash ? dash[2].trim() : '',
    questions,
    warnings,
  };
}
