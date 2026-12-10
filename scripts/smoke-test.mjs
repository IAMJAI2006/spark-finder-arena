// End-to-end check of the hosted backend: anonymous auth, profiles, a server-scored solo run,
// the leaderboard, one party round, and the anti-cheat rules. Run: npm run test:backend
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(readFileSync('.env', 'utf8').split('\n')
  .filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => l.split('=').map((s) => s.trim())));
const make = () => createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (label, ok, extra = '') => { console.log(`${ok ? '✅' : '❌'} ${label}${extra ? ` — ${extra}` : ''}`); if (!ok) failures++; };

async function player(name, avatar) {
  const sb = make();
  const { data, error } = await sb.auth.signInAnonymously();
  if (error) throw error;
  const id = data.user.id;
  const { error: pe } = await sb.from('profiles').insert({ id, display_name: name, avatar, color: '#e9f587' });
  check(`${name}: anonymous sign-in + profile`, !pe, pe?.message);
  return { sb, id };
}

const a = await player('Test Ava', '🧑‍🚀');
const b = await player('Test Host', '🧑‍🏫');

// Anti-cheat: direct writes must fail.
const cheat1 = await a.sb.from('scores').insert({ user_id: a.id, display_name: 'x', avatar: 'x', color: '#000000', score: 99999 });
check('client cannot insert a score', !!cheat1.error, cheat1.error?.message);
const cheat2 = await a.sb.from('profiles').update({ xp: 999999 }).eq('id', a.id);
check('client cannot edit XP', !!cheat2.error, cheat2.error?.message);
const peek = await a.sb.from('questions').select('answer').limit(1);
check('client cannot read the answer key', !!peek.error || peek.data.length === 0, peek.error?.message ?? `${peek.data.length} rows`);
const rude = await a.sb.from('profiles').update({ display_name: 'shit head' }).eq('id', a.id);
check('rude names are rejected', !!rude.error, rude.error?.message);

// Solo run.
const t0 = Date.now();
const start = await a.sb.functions.invoke('start-run', { body: {} });
check('start-run Edge Function', !start.error && start.data?.question?.prompt, start.error?.message ?? `${Date.now() - t0} ms, ai=${start.data?.ai}`);
if (start.data?.question) {
  check('question has no answer key', !('answer' in start.data.question));
  await sleep(Math.max(0, new Date(start.data.starts_at) - new Date(start.data.server_now)) + 200);
  let q = start.data.question, last;
  for (let i = 0; i < 5 && q; i++) {
    const { data, error } = await a.sb.rpc('answer_run', { p_run: start.data.run_id, p_choice: i === 0 ? 0 : 1 });
    if (error) { check('answer_run', false, error.message); break; }
    last = data; q = data.next;
  }
  check('answer_run scores on the server', last && typeof last.score === 'number', `score ${last?.score}, correct ${last?.correct_count}`);
  const fin = await a.sb.functions.invoke('finish-run', { body: { run_id: start.data.run_id } });
  check('finish-run Edge Function', !fin.error && fin.data?.score === last?.score, fin.error?.message ?? `rank ${fin.data?.rank}, +${fin.data?.xp_gained} XP, match ${fin.data?.match?.role_name} (ai=${fin.data?.match?.ai})`);
  const again = await a.sb.functions.invoke('finish-run', { body: { run_id: start.data.run_id } });
  check('finishing twice does not double-count', again.data?.already === true);
}
const board = await make().rpc('get_leaderboard', { p_since: null, p_limit: 10 });
check('leaderboard readable without sign-in', !board.error && board.data.length > 0, board.error?.message ?? `${board.data.length} rows`);

// Party round.
const { data: code, error: ce } = await b.sb.rpc('create_room', { p_rounds: 3 });
check('host creates a room', !ce && /^[A-Z]{4}$/.test(code), ce?.message ?? code);
const joined = await a.sb.rpc('join_room', { p_code: code });
check('player joins the room', !joined.error, joined.error?.message);
const notHost = await a.sb.rpc('next_round', { p_code: code });
check('only the host can start rounds', !!notHost.error, notHost.error?.message);
const nr = await b.sb.rpc('next_round', { p_code: code });
check('host starts round 1', !nr.error, nr.error?.message);
const { data: room } = await a.sb.from('rooms').select('status, question').eq('code', code).single();
check('round question is public, answer is not', room?.question?.prompt && !('answer' in room.question));
await sleep(1100);
const ans = await a.sb.rpc('answer_round', { p_code: code, p_choice: 0 });
check('player locks in an answer', ans.data?.locked === true, ans.error?.message);
const ans2 = await a.sb.rpc('answer_round', { p_code: code, p_choice: 1 });
check('second answer is ignored', ans2.data?.already === true);
const rv = await b.sb.rpc('reveal_round', { p_code: code });
check('host reveals the round', !rv.error, rv.error?.message);
const { data: after } = await b.sb.from('rooms').select('status, reveal').eq('code', code).single();
const { data: rp } = await b.sb.from('room_players').select('score, last_correct').eq('room_code', code).eq('user_id', a.id).single();
check('reveal shows counts and scores', after?.status === 'reveal' && Array.isArray(after.reveal?.counts), `answer ${after?.reveal?.answer}, player score ${rp?.score}`);
const end = await b.sb.rpc('end_room', { p_code: code });
check('host ends the game', !end.error, end.error?.message);
const riddle = await b.sb.functions.invoke('room-riddle', { body: { code } });
check('room-riddle Edge Function responds', !riddle.error, riddle.error?.message ?? JSON.stringify(riddle.data));

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
