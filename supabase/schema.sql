-- =====================================================================
-- Exam platform schema. Run this whole file once in:
-- Supabase dashboard -> SQL Editor -> New query -> paste -> Run
-- Safe to re-run (drops and recreates functions/policies, keeps data).
-- =====================================================================

-- ---------- Tables ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  full_name text not null default '',
  role text not null default 'student' check (role in ('admin','student')),
  created_at timestamptz not null default now()
);

create table if not exists public.exams (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subtitle text not null default '',
  duration_minutes int not null default 60 check (duration_minutes between 1 and 600),
  mark_correct numeric not null default 1,
  mark_wrong numeric not null default 0.25,   -- deducted per wrong answer
  published boolean not null default false,
  question_count int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams(id) on delete cascade,
  idx int not null,                -- 1-based display order
  stem text not null,
  options jsonb not null,          -- ["opt A","opt B","opt C","opt D"]
  src text not null default '',    -- book reference, e.g. ই১-অ১-প১.১-পৃ৫
  unique (exam_id, idx)
);

-- Answer key lives in its own table: students can never select from it.
create table if not exists public.answer_keys (
  question_id uuid primary key references public.questions(id) on delete cascade,
  correct int not null check (correct >= 0),   -- 0-based option index
  explanation text not null default ''
);

create table if not exists public.exam_assignments (
  exam_id uuid not null references public.exams(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  primary key (exam_id, student_id)
);

create table if not exists public.attempts (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  deadline timestamptz not null,
  submitted_at timestamptz,
  auto_submitted boolean not null default false,
  score numeric,
  correct_count int,
  wrong_count int,
  skipped_count int,
  unique (exam_id, student_id)    -- one attempt per exam
);

create table if not exists public.responses (
  attempt_id uuid not null references public.attempts(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  choice int,                      -- null = cleared
  flagged boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (attempt_id, question_id)
);

create index if not exists questions_exam_idx on public.questions(exam_id, idx);
create index if not exists attempts_student_idx on public.attempts(student_id);

-- ---------- Helpers ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

-- New auth user -> profile row (always 'student'; promote admin manually).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, username, full_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'full_name', '')
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Row level security ----------
alter table public.profiles enable row level security;
alter table public.exams enable row level security;
alter table public.questions enable row level security;
alter table public.answer_keys enable row level security;
alter table public.exam_assignments enable row level security;
alter table public.attempts enable row level security;
alter table public.responses enable row level security;

drop policy if exists p_profiles_read on public.profiles;
create policy p_profiles_read on public.profiles for select
  using (id = auth.uid() or public.is_admin());
drop policy if exists p_profiles_admin on public.profiles;
create policy p_profiles_admin on public.profiles for update
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists p_exams_admin on public.exams;
create policy p_exams_admin on public.exams for all
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists p_exams_student on public.exams;
create policy p_exams_student on public.exams for select
  using (published and exists (select 1 from exam_assignments a
         where a.exam_id = exams.id and a.student_id = auth.uid()));

drop policy if exists p_questions_admin on public.questions;
create policy p_questions_admin on public.questions for all
  using (public.is_admin()) with check (public.is_admin());
-- Students read questions only after they have started the exam.
drop policy if exists p_questions_student on public.questions;
create policy p_questions_student on public.questions for select
  using (exists (select 1 from attempts t
         where t.exam_id = questions.exam_id and t.student_id = auth.uid()));

drop policy if exists p_keys_admin on public.answer_keys;
create policy p_keys_admin on public.answer_keys for all
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists p_assign_admin on public.exam_assignments;
create policy p_assign_admin on public.exam_assignments for all
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists p_assign_student on public.exam_assignments;
create policy p_assign_student on public.exam_assignments for select
  using (student_id = auth.uid());

drop policy if exists p_attempts_read on public.attempts;
create policy p_attempts_read on public.attempts for select
  using (student_id = auth.uid() or public.is_admin());
drop policy if exists p_attempts_admin on public.attempts;
create policy p_attempts_admin on public.attempts for delete
  using (public.is_admin());

drop policy if exists p_responses_read on public.responses;
create policy p_responses_read on public.responses for select
  using (public.is_admin() or exists (select 1 from attempts t
         where t.id = responses.attempt_id and t.student_id = auth.uid()));
-- All writes to attempts/responses go through the functions below.

-- ---------- Exam functions ----------

-- Score an attempt (internal).
create or replace function public._score_attempt(p_attempt uuid, p_auto boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_exam uuid; v_mc numeric; v_mw numeric; v_total int;
  v_c int; v_w int;
begin
  select a.exam_id, e.mark_correct, e.mark_wrong, e.question_count
    into v_exam, v_mc, v_mw, v_total
    from attempts a join exams e on e.id = a.exam_id where a.id = p_attempt;

  select count(*) filter (where r.choice = k.correct),
         count(*) filter (where r.choice is not null and r.choice <> k.correct)
    into v_c, v_w
    from responses r join answer_keys k on k.question_id = r.question_id
   where r.attempt_id = p_attempt;

  update attempts set
    submitted_at = coalesce(submitted_at, least(now(), deadline)),
    auto_submitted = case when submitted_at is null then p_auto else auto_submitted end,
    correct_count = v_c, wrong_count = v_w,
    skipped_count = v_total - v_c - v_w,
    score = v_c * v_mc - v_w * v_mw
  where id = p_attempt;
end $$;

-- Submit any attempts whose time ran out (called opportunistically).
create or replace function public.finalize_expired() returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from attempts
            where submitted_at is null and deadline < now() - interval '15 seconds'
              and (student_id = auth.uid() or public.is_admin())
  loop
    perform _score_attempt(r.id, true);
  end loop;
end $$;

-- Start (or resume) an exam. Returns the attempt plus server time.
create or replace function public.start_attempt(p_exam uuid)
returns json language plpgsql security definer set search_path = public as $$
declare v_att attempts; v_dur int;
begin
  if not exists (select 1 from exams e join exam_assignments a on a.exam_id = e.id
                  where e.id = p_exam and e.published and a.student_id = auth.uid()) then
    raise exception 'Exam not available';
  end if;
  select duration_minutes into v_dur from exams where id = p_exam;

  insert into attempts (exam_id, student_id, deadline)
  values (p_exam, auth.uid(), now() + make_interval(mins => v_dur))
  on conflict (exam_id, student_id) do nothing;

  select * into v_att from attempts where exam_id = p_exam and student_id = auth.uid();
  if v_att.submitted_at is null and v_att.deadline < now() then
    perform _score_attempt(v_att.id, true);
    select * into v_att from attempts where id = v_att.id;
  end if;
  return json_build_object('attempt', row_to_json(v_att), 'server_now', now());
end $$;

-- Save one answer. Rejected after submit or after the deadline (+15 s grace).
create or replace function public.save_response(
  p_attempt uuid, p_question uuid, p_choice int, p_flagged boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_att attempts;
begin
  select * into v_att from attempts where id = p_attempt and student_id = auth.uid();
  if v_att.id is null then raise exception 'Not your attempt'; end if;
  if v_att.submitted_at is not null then raise exception 'Already submitted'; end if;
  if now() > v_att.deadline + interval '15 seconds' then raise exception 'Time is over'; end if;
  if not exists (select 1 from questions where id = p_question and exam_id = v_att.exam_id) then
    raise exception 'Bad question';
  end if;
  insert into responses (attempt_id, question_id, choice, flagged, updated_at)
  values (p_attempt, p_question, p_choice, coalesce(p_flagged, false), now())
  on conflict (attempt_id, question_id)
  do update set choice = excluded.choice, flagged = excluded.flagged, updated_at = now();
end $$;

create or replace function public.submit_attempt(p_attempt uuid, p_auto boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from attempts where id = p_attempt and student_id = auth.uid()) then
    raise exception 'Not your attempt';
  end if;
  perform _score_attempt(p_attempt, p_auto);
end $$;

-- Full review (questions + correct answers + student's choices).
-- Only after submission, for the owner or an admin.
create or replace function public.get_review(p_attempt uuid)
returns json language plpgsql security definer set search_path = public as $$
declare v_att attempts;
begin
  select * into v_att from attempts where id = p_attempt;
  if v_att.id is null or not (v_att.student_id = auth.uid() or public.is_admin()) then
    raise exception 'Not allowed';
  end if;
  if v_att.submitted_at is null then
    if v_att.deadline < now() then
      perform _score_attempt(v_att.id, true);
      select * into v_att from attempts where id = p_attempt;
    else
      raise exception 'Not submitted yet';
    end if;
  end if;
  return json_build_object(
    'attempt', row_to_json(v_att),
    'exam', (select row_to_json(e) from exams e where e.id = v_att.exam_id),
    'student', (select json_build_object('username', p.username, 'full_name', p.full_name)
                  from profiles p where p.id = v_att.student_id),
    'items', coalesce((
      select json_agg(json_build_object(
        'idx', q.idx, 'stem', q.stem, 'options', q.options, 'src', q.src,
        'correct', k.correct, 'explanation', k.explanation,
        'choice', r.choice, 'flagged', coalesce(r.flagged, false))
        order by q.idx)
      from questions q
      left join answer_keys k on k.question_id = q.id
      left join responses r on r.question_id = q.id and r.attempt_id = v_att.id
      where q.exam_id = v_att.exam_id), '[]'::json));
end $$;

-- Re-score every submitted attempt of an exam (after fixing the answer key).
create or replace function public.rescore_exam(p_exam uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  for r in select id from attempts where exam_id = p_exam and submitted_at is not null loop
    perform _score_attempt(r.id, false);
  end loop;
end $$;

-- Per-question stats for the admin (how many got each question wrong).
create or replace function public.question_stats(p_exam uuid)
returns table (idx int, stem text, attempts int, wrong int, skipped int)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return query
  select q.idx, q.stem,
    (select count(*)::int from attempts a where a.exam_id = p_exam and a.submitted_at is not null),
    count(*) filter (where r.choice is not null and r.choice <> k.correct)::int,
    ((select count(*)::int from attempts a where a.exam_id = p_exam and a.submitted_at is not null)
       - count(r.choice)::int)
  from questions q
  join answer_keys k on k.question_id = q.id
  left join responses r on r.question_id = q.id
       and r.attempt_id in (select id from attempts a where a.exam_id = p_exam and a.submitted_at is not null)
  where q.exam_id = p_exam
  group by q.idx, q.stem order by q.idx;
end $$;

grant execute on function public.start_attempt(uuid), public.save_response(uuid,uuid,int,boolean),
  public.submit_attempt(uuid,boolean), public.get_review(uuid), public.rescore_exam(uuid),
  public.finalize_expired(), public.question_stats(uuid), public.is_admin() to authenticated;
revoke execute on function public._score_attempt(uuid,boolean) from public, anon, authenticated;
