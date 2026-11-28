# Exam platform

Paste NotebookLM MCQs → publish → the student takes a timed exam on a tablet → both of you see the score and every wrong answer.

- All questions on one page, sticky timer, question map, "পরে দেখব" (flag), auto-save, auto-submit when time runs out
- Marking: +1 correct, −0.25 wrong (changeable per exam), 0 for skipped
- Admin login (you) and student logins (you create them)
- Answer key is never sent to the student's tablet until he submits

## One-time setup (≈15 minutes)

### 1. Supabase (database + logins)
1. Open your Supabase project → **SQL Editor** → **New query** → paste all of `supabase/schema.sql` → **Run**.
2. **Authentication → Sign In / Providers → Email**: turn **off** "Allow new users to sign up" (so only you can create accounts). Keep "Confirm email" off or on — it doesn't matter, students are auto-confirmed.
3. Create your admin account: **Authentication → Users → Add user → Create new user**. Use your email + a password, tick **Auto Confirm User**.
4. Make yourself admin: SQL Editor → run (with your email):
   ```sql
   update profiles set role = 'admin'
   where id = (select id from auth.users where email = 'YOUR-EMAIL');
   ```
5. **Project Settings → API**: copy the **Project URL**, the **anon / publishable** key and the **service_role / secret** key.

### 2. Vercel (website)
1. Push this folder to a new **GitHub** repo (private is fine).
2. Vercel → **Add New → Project** → import the repo. Framework preset: **Vite** (auto-detected).
3. Add **Environment Variables**:
   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | Project URL |
   | `VITE_SUPABASE_ANON_KEY` | anon / publishable key |
   | `SUPABASE_URL` | Project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role / secret key (never share this) |
4. **Deploy**. Open the URL and log in with your email + password.

### 3. Add the student
**Students** → full name, username, password → **Add student**. Give him the website link, username and password. He logs in with just the username.

## Making an exam
1. **Exams → New exam** → paste the NotebookLM text → **Read questions**.
2. Title/subtitle are filled from the header; time defaults to 60 min.
3. Answers: either the paste contains an `[ANS]` line, or paste a key into "Apply key", or tap the correct option on each question. Questions with problems are highlighted ("Show only questions with problems").
4. **Publish**. It appears on the student's home screen.

Fixed a wrong answer later? Open the exam → **Questions & answer key** → change it → **Save changes**. Finished attempts are re-scored automatically.

Need him to retake? Open the exam → Results → **Reset** on his attempt.

### Get answers from NotebookLM
Add this to your NotebookLM prompt, after the `[SRC]` instruction:

> After the [SRC] line, add one more line in the same style with the correct option letter of every question: `[ANS] ১:A | ২:C | ৩:B | ...` covering all questions.

## Local development
```bash
cp .env.example .env   # fill in the values
npm install
npx vercel dev         # runs the site + /api/students together
```
`npm run dev` also works, but adding students needs `vercel dev` (the API route).

Parser check: `npm run test:parser`.

## Files
- `supabase/schema.sql`: tables, security rules, scoring functions
- `src/lib/parser.ts`: reads the pasted questions (Bangla/English, `A)`/`(a)`/`ক)` options, `[SRC]`, `[ANS]`, `Answer:` lines)
- `src/pages/TakeExam.tsx`: exam screen
- `src/pages/ReviewPage.tsx`: result + wrong answers (student and admin)
- `src/pages/Admin*.tsx`: admin screens
- `api/students.ts`: creates/resets/deletes student logins (server-side)
