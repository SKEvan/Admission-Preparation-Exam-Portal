import { toBanglaDigits } from './parser';
export { toBanglaDigits };

export const bn = (n: number | string) => toBanglaDigits(n);
export const fmtScore = (n: number | null | undefined) =>
  n == null ? '—' : bn(Number(n).toFixed(2).replace(/\.?0+$/, ''));
export const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];

export function fmtClock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const pad = (x: number) => String(x).padStart(2, '0');
  return bn(h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`);
}

export function fmtDuration(fromIso: string, toIso: string | null) {
  if (!toIso) return '—';
  const mins = Math.round((new Date(toIso).getTime() - new Date(fromIso).getTime()) / 60000);
  return `${bn(mins)} মিনিট`;
}

export function fmtDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}
