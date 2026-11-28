import { readFileSync } from 'node:fs';
import { parseQuestions } from '../src/lib/parser.ts';
const text = readFileSync(new URL('./sample.txt', import.meta.url), 'utf8');
const r = parseQuestions(text + '\n[ANS] ১:A | ২:B | ৩:C | ৪:D | ৩৯:C | ১২০:D\n');
console.log('TITLE:', r.title, '\nSUB:', r.subtitle, '\nWARN:', r.warnings);
for (const q of r.questions) console.log(q.number, '|', q.stem, '|', q.options.join(' ¦ '), '| ans', q.correct, '| src', q.src, q.issues.length ? '| ISSUES ' + q.issues : '');
