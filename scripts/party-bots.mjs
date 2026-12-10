// Rehearse a party without a room full of people.
//   node scripts/party-bots.mjs join ABCD 5   → 5 bot players join room ABCD, react, and answer
//   node scripts/party-bots.mjs host 2        → a bot host creates a room and runs it; 2 bots play too
// Bots are real anonymous users, so they use the same Realtime and database paths as phones.
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(readFileSync('.env', 'utf8').split('\n')
  .filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => l.split('=').map((s) => s.trim())));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NAMES = ['Bot Aisha', 'Bot Ben', 'Bot Chen', 'Bot Dev', 'Bot Ezra', 'Bot Farah', 'Bot Gwen', 'Bot Hari'];
const AVATARS = ['🧑‍🚀', '👩‍🔬', '🧑‍⚕️', '👷', '🧑‍🏫', '🧑‍🚒', '🧑‍💻', '🧑‍🎨'];
const REACTIONS = ['🔥', '😂', '👏', '😮', '💡'];

async function makeUser(i) {
  const sb = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInAnonymously();
  if (error) throw error;
  const profile = { id: data.user.id, display_name: NAMES[i % NAMES.length], avatar: AVATARS[i % AVATARS.length], color: '#8ddfaa' };
  const { error: pe } = await sb.from('profiles').insert(profile);
  if (pe) throw pe;
  return { sb, profile };
}

async function botPlayer(i, code) {
  const { sb, profile } = await makeUser(i);
  const { error } = await sb.rpc('join_room', { p_code: code });
  if (error) throw error;
  let answered = 0;
  let finished = false;
  const channel = sb.channel(`room:${code}`, { config: { presence: { key: profile.id }, broadcast: { self: false } } });
  const onRoom = async (room) => {
    if (room.status === 'finished') { finished = true; return; }
    if (room.status !== 'question' || answered === room.round) return;
    answered = room.round;
    await sleep(1500 + Math.random() * 6000);
    const choice = Math.floor(Math.random() * room.question.options.length);
    const { data } = await sb.rpc('answer_round', { p_code: code, p_choice: choice });
    if (data?.locked) channel.send({ type: 'broadcast', event: 'answered', payload: { user_id: profile.id } });
  };
  channel
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `code=eq.${code}` }, (p) => onRoom(p.new))
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await channel.track({ user_id: profile.id, name: profile.display_name, avatar: profile.avatar, color: profile.color, role: 'player' });
        const { data: room } = await sb.from('rooms').select('*').eq('code', code).single();
        if (room) onRoom(room);
      }
    });
  console.log(`${profile.avatar} ${profile.display_name} joined ${code}`);
  while (!finished) {
    await sleep(3000 + Math.random() * 5000);
    channel.send({ type: 'broadcast', event: 'reaction', payload: { emoji: REACTIONS[Math.floor(Math.random() * REACTIONS.length)], name: profile.display_name } });
  }
  await sb.removeChannel(channel);
  console.log(`${profile.display_name} done`);
}

async function botHost(players) {
  const { sb } = await makeUser(7);
  const { data: code, error } = await sb.rpc('create_room', { p_rounds: 4 });
  if (error) throw error;
  console.log(`ROOM ${code}  → open #/join/${code} to play along`);
  const bots = Array.from({ length: players }, (_, i) => botPlayer(i, code));
  await sleep(20000); // time for a human to join
  for (;;) {
    const { data } = await sb.rpc('next_round', { p_code: code });
    if (data?.status === 'finished') break;
    console.log(`Round ${data.round} started`);
    await sleep(22000);
    await sb.rpc('reveal_round', { p_code: code });
    console.log(`Round ${data.round} revealed`);
    await sleep(7000);
  }
  console.log('Game finished');
  await Promise.all(bots);
}

const [mode, a, b] = process.argv.slice(2);
if (mode === 'join') await Promise.all(Array.from({ length: Number(b ?? 4) }, (_, i) => botPlayer(i, a.toUpperCase())));
else if (mode === 'host') await botHost(Number(a ?? 2));
else console.log('Usage: node scripts/party-bots.mjs join CODE [count] | host [botPlayers]');
process.exit(0);
