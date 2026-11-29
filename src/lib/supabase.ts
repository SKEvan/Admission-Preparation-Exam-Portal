import { createClient } from '@supabase/supabase-js';

// Accept common copy-paste mistakes: ".../rest/v1/", trailing slash, dashboard links.
function cleanUrl(raw: string | undefined): string {
  const v = (raw ?? '').trim().replace(/^["']|["']$/g, '');
  if (!v) return '';
  const dash = v.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (dash) return `https://${dash[1]}.supabase.co`;
  try { const u = new URL(v.startsWith('http') ? v : `https://${v}`); return `${u.protocol}//${u.host}`; }
  catch { return v; }
}
const url = cleanUrl(import.meta.env.VITE_SUPABASE_URL as string);
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
export const configured = Boolean(url && key);
export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true },
});

// Students log in with a username; Supabase needs an email, so we map it.
export const USER_EMAIL_DOMAIN = 'students.example.com';
export const usernameToEmail = (u: string) =>
  u.includes('@') ? u.trim() : `${u.trim().toLowerCase()}@${USER_EMAIL_DOMAIN}`;

export interface Profile { id: string; username: string; full_name: string; role: 'admin' | 'student'; created_at: string }
export interface Exam {
  id: string; title: string; subtitle: string; duration_minutes: number;
  mark_correct: number; mark_wrong: number; published: boolean;
  question_count: number; created_at: string;
}
export interface Attempt {
  id: string; exam_id: string; student_id: string; started_at: string; deadline: string;
  submitted_at: string | null; auto_submitted: boolean; score: number | null;
  correct_count: number | null; wrong_count: number | null; skipped_count: number | null;
}
export interface Question { id: string; exam_id: string; idx: number; stem: string; options: string[]; src: string }
export interface ReviewItem {
  idx: number; stem: string; options: string[]; src: string;
  correct: number | null; explanation: string; choice: number | null; flagged: boolean;
}
export interface Review {
  attempt: Attempt; exam: Exam; student: { username: string; full_name: string }; items: ReviewItem[];
}

export async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}
