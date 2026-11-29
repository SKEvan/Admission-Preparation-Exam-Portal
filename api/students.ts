// Vercel serverless function: admin-only student account management.
// Needs env vars SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (set in Vercel, never in the browser).
import { createClient } from '@supabase/supabase-js';

const DOMAIN = 'students.example.com'; // must match USER_EMAIL_DOMAIN in src/lib/supabase.ts

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export async function POST(request: Request) {
  const url = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL.trim()).origin : undefined, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return json({ error: 'Server is missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY' }, 500);
  const admin = createClient(url, key, { auth: { persistSession: false } });

  // Verify the caller is a logged-in admin.
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Not logged in' }, 401);
  const { data: who, error: whoErr } = await admin.auth.getUser(token);
  if (whoErr || !who.user) return json({ error: 'Not logged in' }, 401);
  const { data: me } = await admin.from('profiles').select('role').eq('id', who.user.id).single();
  if (me?.role !== 'admin') return json({ error: 'Admins only' }, 403);

  const body = await request.json().catch(() => ({}));
  const action = body.action as string;

  if (action === 'create') {
    const username = String(body.username ?? '').trim().toLowerCase();
    const full_name = String(body.full_name ?? '').trim();
    const password = String(body.password ?? '');
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) return json({ error: 'Username: 3–30 letters/numbers (a-z, 0-9, . _ -)' }, 400);
    if (password.length < 6) return json({ error: 'Password must be at least 6 characters' }, 400);
    const { data, error } = await admin.auth.admin.createUser({
      email: `${username}@${DOMAIN}`, password, email_confirm: true,
      user_metadata: { username, full_name },
    });
    if (error) return json({ error: error.message.includes('already') ? 'That username is taken' : error.message }, 400);
    // The DB trigger creates the profile; make sure name/username are set.
    await admin.from('profiles').upsert({ id: data.user.id, username, full_name, role: 'student' });
    return json({ ok: true });
  }

  if (action === 'reset') {
    const password = String(body.password ?? '');
    if (password.length < 6) return json({ error: 'Password must be at least 6 characters' }, 400);
    const { data: target } = await admin.from('profiles').select('role').eq('id', body.id).single();
    if (target?.role !== 'student') return json({ error: 'Not a student' }, 400);
    const { error } = await admin.auth.admin.updateUserById(body.id, { password });
    return error ? json({ error: error.message }, 400) : json({ ok: true });
  }

  if (action === 'delete') {
    const { data: target } = await admin.from('profiles').select('role').eq('id', body.id).single();
    if (target?.role !== 'student') return json({ error: 'Not a student' }, 400);
    const { error } = await admin.auth.admin.deleteUser(body.id);
    return error ? json({ error: error.message }, 400) : json({ ok: true });
  }

  return json({ error: 'Unknown action' }, 400);
}
