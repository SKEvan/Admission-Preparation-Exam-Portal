// Shuffle option order so the correct answers are spread evenly over A/B/C/D
// and do not follow a pattern. Works on anything with options + correct.
export function shuffleOptions<T extends { options: string[]; correct: number | null }>(list: T[]): T[] {
  const rand = <U,>(a: U[]) => {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  // Balanced target letters (≈ equal A/B/C/D) in random order, never the same
  // letter more than twice in a row. Built by picking, weighted by what's left.
  const left = [0, 1, 2, 3].map((p) => list.filter((_, i) => i % 4 === p).length);
  const targets: number[] = [];
  for (let i = 0; i < list.length; i++) {
    const banned = i >= 2 && targets[i - 1] === targets[i - 2] ? targets[i - 1] : -1;
    let pool = [0, 1, 2, 3].filter((p) => left[p] > 0 && p !== banned);
    if (!pool.length) pool = [0, 1, 2, 3].filter((p) => left[p] > 0);
    const total = pool.reduce((t, p) => t + left[p], 0);
    let r = Math.random() * total, pick = pool[0];
    for (const p of pool) { r -= left[p]; if (r < 0) { pick = p; break; } }
    targets.push(pick); left[pick]--;
  }
  return list.map((q, qi) => {
    // No answer yet → keep original order so a later answer key (A/B/C/D) still matches.
    if (q.correct == null) return q;
    const n = q.options.length;
    const order = rand([...Array(n).keys()]);           // order[newPos] = oldIndex
    if (q.correct != null && n === 4) {
      const t = targets[qi], cur = order.indexOf(q.correct);
      [order[t], order[cur]] = [order[cur], order[t]];
    }
    return { ...q, options: order.map((i) => q.options[i]), correct: q.correct == null ? null : order.indexOf(q.correct) };
  });
}

export function answerSpread(list: { correct: number | null }[]): string {
  const c = [0, 0, 0, 0];
  list.forEach((q) => { if (q.correct != null && q.correct < 4) c[q.correct]++; });
  return `A ${c[0]} · B ${c[1]} · C ${c[2]} · D ${c[3]}`;
}
