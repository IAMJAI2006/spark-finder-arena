import { supabase } from './supabase.js';

/**
 * One Realtime channel per party room, using all three Realtime tools:
 *  - Postgres Changes: the rooms row (phase, question, reveal) and room_players (scores, who answered)
 *  - Presence: who is connected right now
 *  - Broadcast: emoji reactions and "answered!" pings, which never touch the database
 */
export function connectRoom(code, me, role, handlers) {
  let offset = null; // server clock minus local clock, estimated from commit timestamps
  const channel = supabase.channel(`room:${code}`, {
    config: { presence: { key: me.id }, broadcast: { self: false } },
  });

  channel
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `code=eq.${code}` }, (payload) => {
      const commit = Date.parse(payload.commit_timestamp);
      if (Number.isFinite(commit)) {
        const sample = commit - Date.now();
        offset = offset === null ? sample : Math.max(offset, sample); // the least-delayed sample is closest
      }
      if (payload.new && Object.keys(payload.new).length) handlers.onRoom?.(payload.new);
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'room_players', filter: `room_code=eq.${code}` }, (payload) => {
      handlers.onPlayers?.(payload);
    })
    .on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState();
      const online = new Map();
      for (const [key, metas] of Object.entries(state)) online.set(key, metas[0]);
      handlers.onPresence?.(online);
    })
    .on('broadcast', { event: 'reaction' }, ({ payload }) => handlers.onReaction?.(payload))
    .on('broadcast', { event: 'answered' }, ({ payload }) => handlers.onAnswered?.(payload))
    .subscribe(async (status) => {
      handlers.onStatus?.(status);
      if (status === 'SUBSCRIBED') {
        await channel.track({ user_id: me.id, name: me.display_name, avatar: me.avatar, color: me.color, role });
        handlers.onReady?.();
      }
    });

  return {
    send: (event, payload) => channel.send({ type: 'broadcast', event, payload }),
    serverNow: () => Date.now() + (offset ?? 0),
    leave: () => supabase.removeChannel(channel),
  };
}

/** Calls fn at most once per `ms`, trailing. */
export function debounce(fn, ms = 150) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}
