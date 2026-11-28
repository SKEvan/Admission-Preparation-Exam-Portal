# Admission Preparation Exam Portal

A small website for running mock admission exams.

- **Admin (teacher):** paste the MCQs that NotebookLM / Gemini generates → check them → publish → see every result.
- **Student:** logs in on a tablet → takes a timed exam → sees the score and every wrong answer.

**Features**
- All questions on one scrolling page, sticky timer, question map, "পরে দেখব" (flag for later)
- Answers save on every tap; works through Wi-Fi drops; **auto-submits when time is up**
- Marking: **+1 correct, −0.25 wrong, 0 skipped** (changeable per exam)
- Results: score, correct/wrong/skipped, time taken, every wrong answer with the correct one, explanation and book page
- Admin: create student logins, results table, full answer sheet per student, most-missed questions, fix answers later (auto re-score), reset an attempt
- Answer key never reaches the student's device before he submits

**Built with:** React + Vite (website), Supabase (database + logins), Vercel (hosting). All three have free plans that are enough for this.

---

## Contents
1. [What you need](#1-what-you-need)
2. [Set up Supabase (database)](#2-set-up-supabase-database)
3. [Create your admin account](#3-create-your-admin-account)
4. [Copy your Supabase keys](#4-copy-your-supabase-keys)
5. [Put the website online with Vercel](#5-put-the-website-online-with-vercel)
6. [First login and adding the student](#6-first-login-and-adding-the-student)
7. [Generating questions (NotebookLM prompt)](#7-generating-questions-notebooklm-prompt)
8. [Creating and publishing an exam](#8-creating-and-publishing-an-exam)
9. [What the student does](#9-what-the-student-does)
10. [Checking results](#10-checking-results)
11. [Everyday tasks](#11-everyday-tasks)
12. [Updating the website](#12-updating-the-website)
13. [Troubleshooting](#13-troubleshooting)
14. [Running on your own computer (optional)](#14-running-on-your-own-computer-optional)
15. [How it works (for developers)](#15-how-it-works-for-developers)

---

## 1. What you need

| Account | Link | Used for |
|---|---|---|
| GitHub | https://github.com | Stores this code |
| Supabase | https://supabase.com | Database and logins |
| Vercel | https://vercel.com | Hosts the website (sign up **with GitHub**) |

Time needed: about 20 minutes, once.

---

## 2. Set up Supabase (database)

1. Log in to Supabase → **New project**.
   - **Name:** anything, e.g. `exam-portal`
   - **Database password:** click *Generate* and save it somewhere (you will rarely need it)
   - **Region:** pick the closest one (e.g. *Singapore* or *Mumbai* for Bangladesh)
   - Click **Create new project** and wait 1–2 minutes until it finishes.
2. In the left menu open **SQL Editor** → **New query**.
3. Open the file [`supabase/schema.sql`](supabase/schema.sql) from this repo, copy **everything**, paste it into the editor and click **Run**.
   - You should see *"Success. No rows returned"*.
   - It is safe to run again later — it will not delete data.
4. Turn off public sign-up (so only you can create accounts):
   **Authentication** → **Sign In / Providers** (or **Providers → Email**) → turn **off** *"Allow new users to sign up"* → **Save**.

---

## 3. Create your admin account

1. **Authentication** → **Users** → **Add user** → **Create new user**.
   - **Email:** your real email
   - **Password:** choose one (you will log in with this)
   - Tick **Auto Confirm User**
   - Click **Create user**.
2. Make this account the admin. **SQL Editor** → **New query** → paste this, put **your email** in it, and **Run**:

   ```sql
   update profiles set role = 'admin'
   where id = (select id from auth.users where email = 'YOUR-EMAIL@example.com');
   ```

   It should say *"Success. 1 row affected"* (if it says 0 rows, the email doesn't match exactly).

---

## 4. Copy your Supabase keys

Go to **Project Settings** (gear icon) → **API** / **API Keys**. Copy these three into a note for the next step:

| What | Where it is | Looks like |
|---|---|---|
| **Project URL** | Settings → API (or Data API) | `https://abcdefgh.supabase.co` |
| **Public key** | "anon public" key, or "Publishable key" | `eyJhbGci...` or `sb_publishable_...` |
| **Secret key** | "service_role" key, or "Secret key" (click *Reveal*) | `eyJhbGci...` or `sb_secret_...` |

> ⚠️ The **secret key** gives full access to your database. Only paste it into Vercel (next step). Never put it in the code, a chat, or a screenshot.

---

## 5. Put the website online with Vercel

1. Log in to Vercel → **Add New…** → **Project**.
2. Find **Admission-Preparation-Exam-Portal** in the list → **Import**.
   (If it's not listed, click *Adjust GitHub App Permissions* and give Vercel access to this repo.)
3. **Framework Preset:** should say **Vite** automatically. Leave build settings as they are.
4. Open **Environment Variables** and add these **four** (name exactly as written):

   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | Project URL |
   | `VITE_SUPABASE_ANON_KEY` | Public (anon / publishable) key |
   | `SUPABASE_URL` | Project URL (same as above) |
   | `SUPABASE_SERVICE_ROLE_KEY` | Secret (service_role / secret) key |

5. Click **Deploy** and wait about a minute.
6. You get a link like `https://admission-preparation-exam-portal.vercel.app`. That's your website.

> If you add or change an environment variable later, go to **Deployments** → ⋯ on the latest one → **Redeploy**, otherwise the change doesn't apply.

---

## 6. First login and adding the student

1. Open your website link. Log in with **your email** and password from step 3.
   You should see the **Exams** page with *Exams* and *Students* at the top.
2. Click **Students** → fill in:
   - **Full name** — e.g. `Rahim Uddin`
   - **Username** — small letters/numbers only, e.g. `rahim`
   - **Password** — at least 6 characters
   - Click **Add student**.
3. Send the student three things: the **website link**, his **username**, his **password**.
   He logs in with just the username (no email needed).

---

## 7. Generating questions (NotebookLM prompt)

Use this prompt in NotebookLM every time. Only change the lines marked ✏️.

````
তুমি একজন মেডিকেল ভর্তি পরীক্ষার প্রশ্নকর্তা। শুধুমাত্র আমার আপলোড করা সোর্স (বই) থেকে MCQ প্রশ্ন তৈরি করো।

✏️ বিষয়: পদার্থবিজ্ঞান
✏️ পত্র: ১ম পত্র
✏️ অধ্যায়: ১, ২, ৩, ৪
✏️ মোট প্রশ্ন: ১২০

## নিয়ম
1. প্রতিটি প্রশ্ন সোর্সের তথ্য থেকে হবে; সোর্সে নেই এমন কিছু লিখবে না।
2. প্রতিটি প্রশ্নে ঠিক ৪টি অপশন A) B) C) D), এবং ঠিক ১টি সঠিক উত্তর।
3. "সবগুলো", "কোনোটিই নয়", "A ও B উভয়ই" ধরনের অপশন দেবে না।
4. সঠিক উত্তরের অবস্থান A, B, C, D তে প্রায় সমানভাবে ছড়িয়ে দাও; পরপর দুটি প্রশ্নে একই অক্ষর যেন না হয়।
5. কোনো প্রশ্ন পুনরাবৃত্তি করবে না। সব অধ্যায় থেকে সমানুপাতিকভাবে প্রশ্ন নাও।
6. উত্তর লেখার আগে প্রতিটি প্রশ্নের উত্তর সোর্সের সাথে মিলিয়ে যাচাই করো। সন্দেহ থাকলে সেই প্রশ্ন বাদ দিয়ে নতুন প্রশ্ন দাও।
7. সূত্র/একক ইউনিকোড দিয়ে লিখবে (যেমন MLT⁻², u², sin⁻¹, √, ∇, ×, ·)। LaTeX, $ চিহ্ন, ** বোল্ড, টেবিল বা মার্কডাউন ব্যবহার করবে না।
8. পুরো উত্তর একবারই দেবে — মাঝপথে থামবে না, কোনো অংশ দুবার লিখবে না, শুরুতে বা শেষে অতিরিক্ত কথা লিখবে না।

## আউটপুট ফরম্যাট (হুবহু এভাবে)
প্রথম লাইনে শিরোনাম:
মেডিকেল ভর্তি পরীক্ষা — অনুশীলন সেট বিষয়: <বিষয়> | <পত্র> | অধ্যায় <অধ্যায়> পূর্ণমান: <মোট প্রশ্ন>

তারপর প্রতিটি প্রশ্ন এক লাইনে, প্রশ্নের মাঝে একটি ফাঁকা লাইন:
১। প্রশ্ন? A) অপশন B) অপশন C) অপশন D) অপশন

সব প্রশ্নের শেষে ঠিক এই লাইনগুলো, প্রতিটি এক লাইনে, সব প্রশ্ন কভার করে:
[ANS] ১:B | ২:D | ৩:A | ...
[SRC] ১:ই১-অ১-প১.১-পৃ৫ | ২:ই১-অ১-প১.১-পৃ৫ | ...
[EXP] ১:এক লাইনে সংক্ষিপ্ত ব্যাখ্যা (১৫ শব্দের মধ্যে) | ২:... | ...
[CHECK] মোট প্রশ্ন: ১২০ | উত্তর দেওয়া: ১২০/১২০ | অবস্থান A:৩০ B:৩০ C:৩০ D:৩০ | ডুপ্লিকেট: ০ | সাইটেশন: ১২০/১২০

[ANS], [SRC], [EXP] এর ভেতরে লেখায় "|" চিহ্ন ব্যবহার করবে না, কারণ "|" দিয়ে প্রশ্ন আলাদা করা হয়।
````

**Tips**
- Copy NotebookLM's **whole reply** and paste it into the website — nothing to clean up.
- If the reply is cut off (no `[ANS]` line at the end), send in the same chat:
  `বাকি অংশ দাও, শুধু [ANS] [SRC] [EXP] [CHECK] লাইনগুলো` and paste that into **Apply key** (step 8).
- For 240 questions, ask for **two sets of 120** (e.g. chapters 1–4, then 5–8) instead of one huge reply.
- Gemini often puts every correct answer at option **A**, even if told not to. That's fine — the website shuffles the options when saving.
- NotebookLM can be wrong. Spot-check answers in the preview before publishing.

---

## 8. Creating and publishing an exam

1. **Exams** → **+ New exam (paste questions)**.
2. Paste the NotebookLM text → **Read questions →**.
3. Check the boxes that appear:
   - **Title / Subtitle** — filled from the first line; edit if you like.
   - **Time (minutes)** — default **60**.
   - **Deduct per wrong answer** — default **0.25**.
   - **Who can take it** — your students are ticked by default.
4. Read the summary box:
   - *"120 questions · 120 with answers · 0 missing answers"* → good.
   - **Missing answers?** Either paste an answer key into the **Apply key** box (e.g. `[ANS] ১:A | ২:C | ...` or `1-A 2-C 3-B`), or tap the correct option on each question.
   - **Warnings** (e.g. "numbering restarted", "most answers are A") explain what the site did.
   - Tick **Show only questions with problems** to see just the ones needing attention.
   - Tap **Edit** on a question to fix its text, options, explanation or page reference.
5. Keep **Shuffle options when saving** ticked (recommended).
6. Click **Publish**. (Or **Save as draft** to finish later — drafts are invisible to students.)

The exam now appears on the student's home screen.

---

## 9. What the student does

1. Opens the website on the tablet, logs in with username + password.
   *Tip:* in Chrome/Safari use **Add to Home Screen** so it opens like an app.
2. Sees **আমার পরীক্ষা** (my exams) → **পরীক্ষা শুরু করুন** (start) → reads the rules → **শুরু করুন**.
3. During the exam:
   - Tap an option to answer; tap another to change; **উত্তর মুছুন** clears it.
   - **☆ পরে দেখব** marks a question to come back to.
   - **প্রশ্ন তালিকা** shows a grid of all question numbers (green = answered, orange outline = flagged) — tap a number to jump there.
   - The timer is at the top and turns red in the last 5 minutes.
   - "✓ সংরক্ষিত" = saved. "⚠ অফলাইন" = no internet; answers are kept on the tablet and sent automatically when it reconnects.
4. **জমা দিন** (submit) shows how many are unanswered before confirming. When time runs out it submits automatically.
5. Then he sees his score and can filter **ভুল** (wrong), **বাদ** (skipped), **সঠিক** (right), **সব** (all), with the correct answer, explanation and book page.

Each exam can be taken **once**. If the tablet closes mid-exam, logging in again resumes it — but the clock keeps running.

---

## 10. Checking results

- **Exams** page → **Recent results**: every attempt with score, ✓/✗/—, time taken. **View answers** opens his full answer sheet.
- Click an exam's title for:
  - **Results** for that exam
  - **Most missed questions** — shows weak topics
  - **Who can take it**, **Settings**, **Questions & answer key**

---

## 11. Everyday tasks

| I want to… | Do this |
|---|---|
| Fix a wrong answer in the key | Exam → **Open questions & answer key** → tap the right option → **Save changes**. Finished attempts are re-scored automatically. |
| Let him retake an exam | Exam → Results → **Reset** (deletes that attempt) |
| Hide an exam | Exam → **Unpublish** |
| Change time or negative marking | Exam → **Settings** → **Save settings** (time change applies to attempts not yet started) |
| Change his password | **Students** → **Change password** |
| Add another student | **Students** → **Add student**, then tick them under *Who can take it* on each exam |
| Delete an exam | Exam → **Delete exam** (also deletes its results) |

---

## 12. Updating the website

Vercel redeploys automatically whenever new code is pushed to the `main` branch on GitHub. If `supabase/schema.sql` changes, run it again in the Supabase SQL Editor (safe, keeps data).

---

## 13. Troubleshooting

| Problem | Fix |
|---|---|
| Website says **"Setup needed"** | `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` missing or misspelled in Vercel → fix → **Redeploy**. |
| **"Wrong username or password"** for you | Use your **full email** to log in as admin. Check the user exists in Supabase → Authentication → Users. |
| You log in but see the student screen, not Exams/Students | The admin SQL in step 3 wasn't run or matched 0 rows. Run it again with the exact email. |
| **"Profile not found"** | `schema.sql` was run *after* the user was created. Run in SQL Editor: `insert into profiles (id, username) select id, email from auth.users on conflict do nothing;` then redo the admin SQL. |
| **Add student** fails with "Server is missing SUPABASE_URL…" | Add `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in Vercel → **Redeploy**. |
| **Add student** fails with "Not logged in" / "Admins only" | Log out and back in; check you are admin (step 3). |
| Student doesn't see the exam | Exam must be **Published** and the student ticked under **Who can take it**. |
| Can't publish | Some questions have no correct answer — set them first (the box shows how many). |
| Questions read wrongly (wrong count, options missing) | Make sure each question starts with a number like `১।` or `1.` and options are labelled `A)` `B)` `C)` `D)`. Fix individual ones with **Edit** in the preview. |
| Supabase project "paused" | Free projects pause after ~1 week with no use. Open the Supabase dashboard → **Restore project**. |

---

## 14. Running on your own computer (optional)

Needs [Node.js](https://nodejs.org) 20+.

```bash
git clone https://github.com/SKEvan/Admission-Preparation-Exam-Portal.git
cd Admission-Preparation-Exam-Portal
npm install
cp .env.example .env      # then open .env and fill in the 4 values from step 4
npx vercel dev            # website + student API at http://localhost:3000
```

`npm run dev` also works for everything except **Add student** (that needs the API route, which `vercel dev` provides).

Check the question reader: `npm run test:parser`

---

## 15. How it works (for developers)

```
api/students.ts            Vercel function: create / reset / delete student logins (uses the secret key, admin-only)
supabase/schema.sql        Tables, row-level security, scoring and exam functions
src/lib/parser.ts          Reads pasted MCQs: Bangla/English numbering, A) (a) ক) options,
                           [ANS] [SRC] [EXP] [CHECK] lines, "Answer:" lines, repeated pastes
src/pages/TakeExam.tsx     Exam screen: timer, auto-save queue, offline backup, auto-submit
src/pages/ReviewPage.tsx   Result + answer review (student and admin)
src/pages/Admin*.tsx       Admin screens
```

**Security model**
- Students log in with a username, stored as `username@students.example.com` in Supabase Auth.
- Row-level security: a student can read only published exams assigned to him, and questions only after starting.
- The answer key is in its own table students can't read. Saving answers, submitting and scoring happen in database functions that check the deadline (15-second grace) — the tablet's clock can't extend the time.
- The review (with correct answers) is returned only after submission, to the student himself or an admin.
