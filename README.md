# Spark Finder Arena

A live career quiz party for primary-school kids, and the multiplayer sequel to [Spark Finder](https://spark-finder-chi.vercel.app), the 3D Singapore career planet.

**Play:** https://iamjai2006.github.io/spark-finder-arena/

Everyone in the room plays on their phone. The questions come from the original game's 27 careers across 7 industries: Engineering, Medicine, Health, Civil engineering, Finance, Civil service and Education.

## How to play

- **Spark Run (solo):** answer as many career questions as you can in 60 seconds. Fast answers and streaks earn bonus points. Your best score goes on the live leaderboard.
- **Party mode:** the host opens **Host a party** on a big screen. Players scan the QR code or enter the 4-letter room code. Each round, everyone answers the same question, then the big screen shows the answer, the vote split and the scores. Players can send emoji reactions to the big screen at any time.
- **Explorer profile:** no sign-up. Pick a name, an avatar and a colour, then earn XP, levels, industry badges and new avatars.

## What Supabase does

| Feature | Supabase piece | Where |
| --- | --- | --- |
| Top-10 leaderboard, updating live | Database + Postgres Changes | `scores` table, `get_leaderboard()`, `src/screens/board.js` |
| Profiles without a sign-up form | Auth (anonymous sign-ins) + Database | `profiles` table, `src/lib/supabase.js` |
| Server-checked scores (no cheating) | Postgres functions + Edge Functions | `answer_run()`, `finalize_run()`, `start-run`, `finish-run` |
| AI Spark Riddles and career matches | Edge Functions + OpenAI | `supabase/functions/_shared/ai.ts` |
| Party rooms | Realtime: Postgres Changes, Presence and Broadcast | `src/lib/room.js`, `src/screens/host.js`, `src/screens/player.js` |

### Why the leaderboard can't be faked

- The answer key lives in `public.questions`, which browsers cannot read at all.
- A run is created by the `start-run` Edge Function. Each answer goes to `answer_run()`, a `SECURITY DEFINER` function. It checks the answer, times it with the database clock, and adds the points. The browser only learns whether an answer was right after it has answered.
- The 60-second window is enforced on the server, and answers after the deadline are refused.
- `finish-run` recomputes the final score from the answers the database recorded, then writes the leaderboard row. Browsers have no insert or update rights on `scores`, or on the stats columns of `profiles`.
- In party mode, nobody can read another player's answer until the round is revealed.

### AI (OpenAI through Edge Functions)

- **Spark Riddles:** `start-run` asks OpenAI to write one new question about a real Spark Finder career. It's slotted into the player's run in the background, so the game never waits for it. Hosts get one as the final party round (`room-riddle`).
- **Career match:** `finish-run` picks the career that best fits what the player knew, with a short personal message.
- The OpenAI key is stored only as an Edge Function secret. Without a key, the game uses built-in questions and a built-in career match.

To turn AI on:

```sh
supabase secrets set OPENAI_API_KEY=sk-... --remote=ctedadtpcytdxnwjmxbg
# optional: supabase secrets set OPENAI_MODEL=gpt-4o-mini --remote=ctedadtpcytdxnwjmxbg
```

## Run locally

```sh
npm install
npm run dev          # http://localhost:5173
npm run test:backend # end-to-end checks against the hosted Supabase project

# Rehearse a party without a crowd
node scripts/party-bots.mjs join ABCD 6   # 6 bot players join room ABCD (you host in the browser)
node scripts/party-bots.mjs host 2        # a bot host runs a room; join it from your phone
```

`.env` holds the project URL and the **publishable** key. Both are safe to ship to browsers, because Row Level Security and the database functions decide what that key can do.

## Project layout

```
src/                   Vite + vanilla JS frontend
  lib/                 Supabase client, API calls, Realtime room channel, UI helpers, sounds
  screens/             home, onboarding, solo run, leaderboard, profile, party host, party player
supabase/
  migrations/          schema, RLS, game functions, question bank (93 questions)
  functions/           start-run, finish-run, room-riddle (+ _shared/ai.ts)
scripts/
  build-questions.mjs  regenerates the question bank from the original Spark Finder curriculum
  smoke-test.mjs       backend checks: auth, scoring, anti-cheat, party rounds
```

Deploys to GitHub Pages on every push to `main` (`.github/workflows/deploy.yml`).
