-- Spark Finder Arena: profiles, server-scored solo runs, leaderboard, and party rooms.
-- Every score-changing write goes through SECURITY DEFINER functions, so clients can
-- read what they need but can never write a score directly.

-- ─────────────────────────────────────────────────────────────
-- Profiles (one per anonymous or signed-in user)
-- ─────────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 16),
  avatar text not null default '🧑‍🚀' check (char_length(avatar) <= 16),
  color text not null default '#e9f587' check (color ~ '^#[0-9a-fA-F]{6}$'),
  xp integer not null default 0,
  best_score integer not null default 0,
  games_played integer not null default 0,
  party_games integer not null default 0,
  party_wins integer not null default 0,
  correct_answers integer not null default 0,
  industry_correct jsonb not null default '{}'::jsonb,
  badges text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Keep names friendly for a room full of kids.
create or replace function public.guard_profile_name()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.display_name := btrim(regexp_replace(new.display_name, '\s+', ' ', 'g'));
  -- Long words match anywhere; short ones only as whole words, so names like Ashita or Dickson still work.
  if lower(new.display_name) ~ '(fuck|cunt|bitch|nigg|whore|asshole|retard|porn|slut)'
     or lower(new.display_name) ~ '\m(shit|dick|sex|fag|pussy|bastard|cock)\M' then
    raise exception 'Please choose a friendlier name.' using errcode = '22023';
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_guard_name
  before insert or update of display_name, avatar, color on public.profiles
  for each row execute function public.guard_profile_name();

alter table public.profiles enable row level security;
create policy "Profiles are visible to everyone" on public.profiles
  for select to anon, authenticated using (true);
create policy "Players create their own profile" on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));
create policy "Players edit their own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Players may only touch cosmetic columns. Stats are written by the functions below.
revoke insert, update, delete, truncate on public.profiles from anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant insert (id, display_name, avatar, color) on public.profiles to authenticated;
grant update (display_name, avatar, color) on public.profiles to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Question bank. The answer key never leaves the database.
-- ─────────────────────────────────────────────────────────────
create table public.questions (
  id bigint generated always as identity primary key,
  industry text not null,
  role_id text,
  role_name text,
  icon text not null default '✨',
  kind text not null default 'quiz' check (kind in ('quiz', 'career', 'skill', 'ai')),
  prompt text not null,
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 4),
  answer smallint not null,
  explanation text not null default '',
  source text not null default 'spark-finder',
  created_at timestamptz not null default now(),
  check (answer >= 0 and answer < jsonb_array_length(options))
);
create index questions_source_idx on public.questions (source);
alter table public.questions enable row level security;
-- No policies on purpose: anon and authenticated cannot read the answer key.
revoke all on public.questions from anon, authenticated;

create or replace function public.public_question(q public.questions)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'id', q.id, 'industry', q.industry, 'role', q.role_name, 'icon', q.icon,
    'kind', q.kind, 'prompt', q.prompt, 'options', q.options
  )
$$;

-- ─────────────────────────────────────────────────────────────
-- Solo runs: 60 seconds, scored answer by answer on the server.
-- ─────────────────────────────────────────────────────────────
create table public.runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question_ids bigint[] not null,
  idx integer not null default 0,
  score integer not null default 0,
  correct integer not null default 0,
  streak integer not null default 0,
  best_streak integer not null default 0,
  answers jsonb not null default '[]'::jsonb,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  last_at timestamptz not null,
  finished_at timestamptz,
  ai_question_id bigint,
  created_at timestamptz not null default now()
);
create index runs_user_idx on public.runs (user_id, created_at desc);
alter table public.runs enable row level security;
create policy "Players read their own runs" on public.runs
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.runs from anon;
revoke insert, update, delete, truncate on public.runs from authenticated;

-- Leaderboard entries, written only by finalize_run().
create table public.scores (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid unique references public.runs(id) on delete set null,
  display_name text not null,
  avatar text not null,
  color text not null,
  score integer not null,
  correct integer not null default 0,
  answered integer not null default 0,
  best_streak integer not null default 0,
  created_at timestamptz not null default now()
);
create index scores_score_idx on public.scores (score desc, created_at);
create index scores_user_idx on public.scores (user_id, score desc);
alter table public.scores enable row level security;
create policy "Scores are visible to everyone" on public.scores
  for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.scores from anon, authenticated;

-- Called by the start-run Edge Function (service role only).
create or replace function public.create_run(p_user uuid, p_count integer default 20)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_ids bigint[];
  v_run public.runs;
  v_first jsonb;
begin
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'Create your explorer profile first.' using errcode = '22023';
  end if;
  select array_agg(id) into v_ids from (
    select id from public.questions where source = 'spark-finder' order by random() limit p_count
  ) s;
  insert into public.runs (user_id, question_ids, starts_at, ends_at, last_at)
  values (p_user, v_ids, now() + interval '3 seconds', now() + interval '63 seconds', now() + interval '3 seconds')
  returning * into v_run;
  select public.public_question(q) into v_first from public.questions q where q.id = v_ids[1];
  return jsonb_build_object(
    'run_id', v_run.id, 'starts_at', v_run.starts_at, 'ends_at', v_run.ends_at,
    'server_now', now(), 'question', v_first, 'index', 0
  );
end $$;

-- Called by the start-run Edge Function after OpenAI writes a Spark Riddle.
-- Slots the riddle in right after the question the player is looking at now.
create or replace function public.splice_ai_question(p_run uuid, p_question bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_ok boolean;
begin
  update public.runs
     set question_ids = question_ids[1:idx + 1] || p_question || question_ids[idx + 2:],
         ai_question_id = p_question
   where id = p_run and finished_at is null and ai_question_id is null
     and clock_timestamp() < ends_at - interval '6 seconds'
  returning true into v_ok;
  return coalesce(v_ok, false);
end $$;

-- Called by players for every answer. The server decides correctness, speed bonus and streak.
create or replace function public.answer_run(p_run uuid, p_choice integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.runs;
  q public.questions;
  v_now timestamptz := clock_timestamp();
  v_ok boolean;
  v_points integer := 0;
  v_elapsed numeric;
  v_total integer;
  v_next jsonb;
begin
  select * into r from public.runs where id = p_run and user_id = auth.uid() for update;
  if not found then raise exception 'Run not found.' using errcode = '22023'; end if;
  if r.finished_at is not null then raise exception 'This run is already finished.' using errcode = '22023'; end if;
  if v_now < r.starts_at - interval '0.5 seconds' then raise exception 'Wait for the countdown.' using errcode = '22023'; end if;
  v_total := coalesce(array_length(r.question_ids, 1), 0);
  if v_now > r.ends_at + interval '1.5 seconds' or r.idx >= v_total then
    return jsonb_build_object('done', true, 'timeout', v_now > r.ends_at, 'score', r.score, 'correct_count', r.correct);
  end if;

  select * into q from public.questions where id = r.question_ids[r.idx + 1];
  v_ok := (p_choice = q.answer);
  v_elapsed := greatest(0, extract(epoch from v_now - r.last_at));
  if v_ok then
    -- 100 base, up to +50 for answering within 3 s (fading to 0 at 12 s), +10 per streak step (max +50).
    v_points := 100 + greatest(0, least(50, round(50 * (12 - v_elapsed) / 9)))::integer + least(r.streak, 5) * 10;
  end if;

  update public.runs set
    idx = idx + 1,
    score = score + v_points,
    correct = correct + v_ok::integer,
    streak = case when v_ok then streak + 1 else 0 end,
    best_streak = greatest(best_streak, case when v_ok then streak + 1 else 0 end),
    last_at = v_now + interval '0.9 seconds', -- the feedback card is on screen for ~0.9 s
    answers = answers || jsonb_build_array(jsonb_build_object(
      'q', q.id, 'c', p_choice, 'ok', v_ok, 'p', v_points, 'i', q.industry, 't', round(v_elapsed, 2)))
  where id = p_run
  returning * into r;

  if r.idx < v_total and v_now < r.ends_at then
    select public.public_question(nq) into v_next from public.questions nq where nq.id = r.question_ids[r.idx + 1];
  end if;

  return jsonb_build_object(
    'correct', v_ok, 'answer', q.answer, 'explanation', q.explanation, 'points', v_points,
    'score', r.score, 'streak', r.streak, 'correct_count', r.correct, 'index', r.idx,
    'next', v_next, 'done', v_next is null
  );
end $$;

-- Called by the finish-run Edge Function (service role only). Idempotent.
create or replace function public.finalize_run(p_run uuid, p_user uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.runs;
  p public.profiles;
  a jsonb;
  v_run_ind jsonb := '{}'::jsonb;
  v_all_ind jsonb;
  v_badges text[];
  v_new_badges text[] := '{}';
  v_xp integer;
  v_prev_best integer;
  v_rank integer;
  v_ind text;
begin
  select * into r from public.runs where id = p_run and user_id = p_user for update;
  if not found then raise exception 'Run not found.' using errcode = '22023'; end if;
  select * into p from public.profiles where id = p_user for update;

  for a in select * from jsonb_array_elements(r.answers) loop
    if (a->>'ok')::boolean then
      v_run_ind := jsonb_set(v_run_ind, array[a->>'i'], to_jsonb(coalesce((v_run_ind->>(a->>'i'))::int, 0) + 1));
    end if;
  end loop;

  if r.finished_at is not null then
    return jsonb_build_object('already', true, 'score', r.score, 'correct', r.correct,
      'answered', r.idx, 'best_streak', r.best_streak, 'run_industries', v_run_ind,
      'xp_gained', 0, 'xp', p.xp, 'new_badges', '[]'::jsonb, 'is_best', false,
      'rank', (select count(*) + 1 from (select max(score) s from public.scores group by user_id) b where b.s > r.score));
  end if;

  update public.runs set finished_at = now() where id = p_run;

  insert into public.scores (user_id, run_id, display_name, avatar, color, score, correct, answered, best_streak)
  values (p_user, p_run, p.display_name, p.avatar, p.color, r.score, r.correct, r.idx, r.best_streak);

  v_all_ind := p.industry_correct;
  for v_ind in select jsonb_object_keys(v_run_ind) loop
    v_all_ind := jsonb_set(v_all_ind, array[v_ind], to_jsonb(coalesce((v_all_ind->>v_ind)::int, 0) + (v_run_ind->>v_ind)::int));
  end loop;
  -- A badge unlocks after 3 correct answers in an industry, across all runs.
  select coalesce(array_agg(k order by k), '{}') into v_badges
    from jsonb_each_text(v_all_ind) e(k, v) where v::int >= 3;
  select coalesce(array_agg(b), '{}') into v_new_badges from unnest(v_badges) b where not (b = any(p.badges));

  v_xp := r.score / 10 + r.correct * 5;
  v_prev_best := p.best_score;
  update public.profiles set
    xp = xp + v_xp,
    best_score = greatest(best_score, r.score),
    games_played = games_played + 1,
    correct_answers = correct_answers + r.correct,
    industry_correct = v_all_ind,
    badges = v_badges
  where id = p_user returning * into p;

  select count(*) + 1 into v_rank
    from (select max(score) s from public.scores group by user_id) b where b.s > r.score;

  return jsonb_build_object(
    'score', r.score, 'correct', r.correct, 'answered', r.idx, 'best_streak', r.best_streak,
    'run_industries', v_run_ind, 'all_industries', v_all_ind,
    'xp_gained', v_xp, 'xp', p.xp, 'badges', to_jsonb(p.badges), 'new_badges', to_jsonb(v_new_badges),
    'is_best', r.score > v_prev_best, 'best_score', p.best_score, 'rank', v_rank
  );
end $$;

-- Top players: each player's best score, current name and avatar.
create or replace function public.get_leaderboard(p_since timestamptz default null, p_limit integer default 10)
returns table (rank bigint, user_id uuid, display_name text, avatar text, color text, score integer, correct integer, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  with best as (
    select distinct on (s.user_id) s.user_id, s.score, s.correct, s.created_at, s.display_name, s.avatar, s.color
    from public.scores s
    where p_since is null or s.created_at >= p_since
    order by s.user_id, s.score desc, s.created_at asc
  )
  select rank() over (order by b.score desc), b.user_id,
         coalesce(p.display_name, b.display_name), coalesce(p.avatar, b.avatar), coalesce(p.color, b.color),
         b.score, b.correct, b.created_at
  from best b left join public.profiles p on p.id = b.user_id
  order by b.score desc, b.created_at asc
  limit least(greatest(p_limit, 1), 50)
$$;

-- ─────────────────────────────────────────────────────────────
-- Party rooms: everyone answers the same question at the same time.
-- ─────────────────────────────────────────────────────────────
create table public.rooms (
  code text primary key check (code ~ '^[A-Z]{4}$'),
  host_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'lobby' check (status in ('lobby', 'question', 'reveal', 'finished')),
  round integer not null default 0,
  total_rounds integer not null default 8,
  question_ids bigint[] not null,
  question jsonb,
  reveal jsonb,
  round_seconds integer not null default 20,
  round_started_at timestamptz,
  round_ends_at timestamptz,
  ai_question_id bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.rooms enable row level security;
create policy "Rooms are visible to signed-in players" on public.rooms
  for select to authenticated using (true);
revoke all on public.rooms from anon;
revoke insert, update, delete, truncate on public.rooms from authenticated;

create table public.room_players (
  room_code text not null references public.rooms(code) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  avatar text not null,
  color text not null,
  score integer not null default 0,
  answered_round integer not null default 0,
  last_correct boolean,
  last_points integer not null default 0,
  streak integer not null default 0,
  joined_at timestamptz not null default now(),
  primary key (room_code, user_id)
);
alter table public.room_players enable row level security;
create policy "Room players are visible to signed-in players" on public.room_players
  for select to authenticated using (true);
revoke all on public.room_players from anon;
revoke insert, update, delete, truncate on public.room_players from authenticated;

create table public.room_answers (
  room_code text not null references public.rooms(code) on delete cascade,
  round integer not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  choice smallint not null,
  correct boolean not null,
  points integer not null,
  answered_at timestamptz not null default now(),
  primary key (room_code, round, user_id)
);
alter table public.room_answers enable row level security;
-- No policies: nobody can peek at other players' answers mid-round.
revoke all on public.room_answers from anon, authenticated;

create or replace function public.create_room(p_rounds integer default 8)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
  v_ids bigint[];
  v_letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_rounds integer := least(greatest(coalesce(p_rounds, 8), 3), 15);
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  loop
    v_code := '';
    for i in 1..4 loop
      v_code := v_code || substr(v_letters, 1 + floor(random() * length(v_letters))::int, 1);
    end loop;
    exit when not exists (select 1 from public.rooms where code = v_code);
  end loop;
  -- Mix industries: shuffle within each industry, then interleave.
  select array_agg(id order by rn, random()) into v_ids from (
    select id, row_number() over (partition by industry order by random()) rn
    from public.questions where source = 'spark-finder'
  ) s where rn <= 3;
  v_ids := v_ids[1:v_rounds];
  insert into public.rooms (code, host_id, question_ids, total_rounds) values (v_code, auth.uid(), v_ids, v_rounds);
  return v_code;
end $$;

create or replace function public.join_room(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  p public.profiles;
begin
  select * into v_room from public.rooms where code = upper(btrim(p_code));
  if not found then raise exception 'No room with that code.' using errcode = '22023'; end if;
  if v_room.status = 'finished' then raise exception 'That game has finished.' using errcode = '22023'; end if;
  select * into p from public.profiles where id = auth.uid();
  if not found then raise exception 'Create your explorer profile first.' using errcode = '22023'; end if;
  insert into public.room_players (room_code, user_id, display_name, avatar, color)
  values (v_room.code, p.id, p.display_name, p.avatar, p.color)
  on conflict (room_code, user_id) do update
    set display_name = excluded.display_name, avatar = excluded.avatar, color = excluded.color;
  return jsonb_build_object('code', v_room.code, 'status', v_room.status, 'round', v_room.round);
end $$;

create or replace function public.finish_room_internal(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_top integer;
begin
  update public.rooms set status = 'finished', question = null, updated_at = now()
   where code = p_code and status <> 'finished';
  if not found then return; end if;
  select max(score) into v_top from public.room_players where room_code = p_code;
  update public.profiles pr set
    xp = pr.xp + rp.score / 50 + 10,
    party_games = pr.party_games + 1,
    party_wins = pr.party_wins + (rp.score = v_top and v_top > 0)::int
  from public.room_players rp
  where rp.room_code = p_code and rp.user_id = pr.id;
end $$;

create or replace function public.next_round(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  q public.questions;
begin
  select * into v_room from public.rooms where code = p_code for update;
  if not found then raise exception 'No room with that code.' using errcode = '22023'; end if;
  if v_room.host_id <> auth.uid() then raise exception 'Only the host can do that.' using errcode = '42501'; end if;
  if v_room.status not in ('lobby', 'reveal') then raise exception 'Finish this round first.' using errcode = '22023'; end if;
  if v_room.round >= v_room.total_rounds then
    perform public.finish_room_internal(p_code);
    return jsonb_build_object('status', 'finished');
  end if;
  select * into q from public.questions where id = v_room.question_ids[v_room.round + 1];
  update public.rooms set
    status = 'question',
    round = round + 1,
    question = public.public_question(q) || jsonb_build_object('round', v_room.round + 1, 'total', v_room.total_rounds),
    reveal = null,
    round_started_at = now() + interval '1 second',
    round_ends_at = now() + interval '1 second' + make_interval(secs => v_room.round_seconds),
    updated_at = now()
  where code = p_code;
  return jsonb_build_object('status', 'question', 'round', v_room.round + 1);
end $$;

create or replace function public.answer_round(p_code text, p_choice integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  q public.questions;
  v_now timestamptz := clock_timestamp();
  v_ok boolean;
  v_points integer := 0;
  v_frac numeric;
begin
  select * into v_room from public.rooms where code = p_code;
  if not found or v_room.status <> 'question' then
    return jsonb_build_object('locked', false, 'reason', 'not_open');
  end if;
  if v_now > v_room.round_ends_at + interval '1 second' then
    return jsonb_build_object('locked', false, 'reason', 'too_late');
  end if;
  if not exists (select 1 from public.room_players where room_code = p_code and user_id = auth.uid()) then
    raise exception 'Join the room first.' using errcode = '42501';
  end if;
  select * into q from public.questions where id = v_room.question_ids[v_room.round];
  v_ok := (p_choice = q.answer);
  if v_ok then
    v_frac := greatest(0, least(1, extract(epoch from v_now - v_room.round_started_at) / v_room.round_seconds));
    v_points := 500 + round(500 * (1 - v_frac))::integer;
  end if;
  insert into public.room_answers (room_code, round, user_id, choice, correct, points)
  values (p_code, v_room.round, auth.uid(), p_choice, v_ok, v_points)
  on conflict do nothing;
  if not found then
    return jsonb_build_object('locked', true, 'already', true);
  end if;
  update public.room_players set answered_round = v_room.round where room_code = p_code and user_id = auth.uid();
  return jsonb_build_object('locked', true, 'round', v_room.round);
end $$;

create or replace function public.reveal_round(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  q public.questions;
  v_counts jsonb;
  v_answered integer;
begin
  select * into v_room from public.rooms where code = p_code for update;
  if not found then raise exception 'No room with that code.' using errcode = '22023'; end if;
  if v_room.status <> 'question' then return jsonb_build_object('status', v_room.status); end if;
  -- The host reveals; any player may reveal once the timer is well past, in case the host's screen dropped.
  if v_room.host_id <> auth.uid() and clock_timestamp() < v_room.round_ends_at + interval '3 seconds' then
    raise exception 'Only the host can reveal early.' using errcode = '42501';
  end if;
  select * into q from public.questions where id = v_room.question_ids[v_room.round];

  select coalesce(jsonb_agg(coalesce(c.n, 0) order by o.i), '[]'::jsonb) into v_counts
  from generate_series(0, jsonb_array_length(q.options) - 1) o(i)
  left join (select choice, count(*) n from public.room_answers
             where room_code = p_code and round = v_room.round group by choice) c on c.choice = o.i;
  select count(*) into v_answered from public.room_answers where room_code = p_code and round = v_room.round;

  update public.room_players rp set
    score = rp.score + coalesce(ra.points, 0),
    last_correct = ra.correct,
    last_points = coalesce(ra.points, 0),
    streak = case when coalesce(ra.correct, false) then rp.streak + 1 else 0 end
  from public.room_players rp2
  left join public.room_answers ra
    on ra.room_code = rp2.room_code and ra.user_id = rp2.user_id and ra.round = v_room.round
  where rp.room_code = p_code and rp2.room_code = rp.room_code and rp2.user_id = rp.user_id;

  update public.rooms set
    status = 'reveal',
    reveal = jsonb_build_object('answer', q.answer, 'explanation', q.explanation, 'counts', v_counts, 'answered', v_answered),
    updated_at = now()
  where code = p_code;
  return jsonb_build_object('status', 'reveal');
end $$;

create or replace function public.end_room(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.rooms where code = p_code and host_id = auth.uid()) then
    raise exception 'Only the host can end the game.' using errcode = '42501';
  end if;
  perform public.finish_room_internal(p_code);
end $$;

-- ─────────────────────────────────────────────────────────────
-- Function permissions
-- ─────────────────────────────────────────────────────────────
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.answer_run(uuid, integer) to authenticated;
grant execute on function public.get_leaderboard(timestamptz, integer) to anon, authenticated;
grant execute on function public.create_room(integer) to authenticated;
grant execute on function public.join_room(text) to authenticated;
grant execute on function public.next_round(text) to authenticated;
grant execute on function public.answer_round(text, integer) to authenticated;
grant execute on function public.reveal_round(text) to authenticated;
grant execute on function public.end_room(text) to authenticated;
grant execute on function public.create_run(uuid, integer) to service_role;
grant execute on function public.splice_ai_question(uuid, bigint) to service_role;
grant execute on function public.finalize_run(uuid, uuid) to service_role;
-- Trigger and helper functions are called internally by their owner.
grant execute on function public.public_question(public.questions) to service_role;

-- ─────────────────────────────────────────────────────────────
-- Realtime: leaderboard and party screens update themselves.
-- ─────────────────────────────────────────────────────────────
alter publication supabase_realtime add table public.scores, public.rooms, public.room_players;
