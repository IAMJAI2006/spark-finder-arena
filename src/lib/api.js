import { supabase } from './supabase.js';

async function invoke(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let message = error.message;
    try {
      const detail = await error.context?.json?.();
      if (detail?.error) message = detail.error;
    } catch { /* keep the generic message */ }
    throw new Error(message);
  }
  return data;
}

async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

function must({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

export const api = {
  getProfile: async (id) => must(await supabase.from('profiles').select('*').eq('id', id).maybeSingle()),
  createProfile: async (profile) => must(await supabase.from('profiles').insert(profile).select('*').single()),
  updateProfile: async (id, changes) => must(await supabase.from('profiles').update(changes).eq('id', id).select('*').single()),

  // Solo: the Edge Function creates the run; the database scores each answer.
  startRun: () => invoke('start-run', {}),
  answerRun: (runId, choice) => rpc('answer_run', { p_run: runId, p_choice: choice }),
  finishRun: (runId) => invoke('finish-run', { run_id: runId }),
  leaderboard: (since = null, limit = 10) => rpc('get_leaderboard', { p_since: since, p_limit: limit }),

  // Party rooms
  createRoom: (rounds = 8) => rpc('create_room', { p_rounds: rounds }),
  roomRiddle: (code) => invoke('room-riddle', { code }).catch(() => null),
  joinRoom: (code) => rpc('join_room', { p_code: code }),
  nextRound: (code) => rpc('next_round', { p_code: code }),
  answerRound: (code, choice) => rpc('answer_round', { p_code: code, p_choice: choice }),
  revealRound: (code) => rpc('reveal_round', { p_code: code }),
  endRoom: (code) => rpc('end_room', { p_code: code }),
  getRoom: async (code) => must(await supabase.from('rooms').select('*').eq('code', code).maybeSingle()),
  getRoomPlayers: async (code) => must(await supabase.from('room_players').select('*').eq('room_code', code)
    .order('score', { ascending: false }).order('joined_at')),
};

/** Start of today in the player's time zone, for the "Today" leaderboard. */
export const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };
