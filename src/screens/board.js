import { supabase } from '../lib/supabase.js';
import { api, startOfToday } from '../lib/api.js';
import { topbar, bindTopbar, leaderboardList, loading } from '../lib/ui.js';
import { debounce } from '../lib/room.js';

export function mount(root, ctx) {
  let scope = 'today';
  root.innerHTML = `<div class="screen board-screen">
    ${topbar(ctx, { back: true, title: 'Leaderboard' })}
    <section class="panel big-board">
      <div class="board-title">
        <h1>🏆 Top 10 sparks</h1>
        <p class="muted live"><span class="dot"></span> Updates live as runs finish</p>
      </div>
      <div class="tabs" role="tablist">
        <button role="tab" data-scope="today" aria-selected="true">Today</button>
        <button role="tab" data-scope="all" aria-selected="false">All time</button>
      </div>
      <div id="board">${loading('')}</div>
      <a class="btn btn-primary" href="#/solo">▶ Play a Spark Run</a>
    </section>
  </div>`;
  bindTopbar(root);
  const target = root.querySelector('#board');

  const load = async () => {
    try {
      const rows = await api.leaderboard(scope === 'today' ? startOfToday() : null, 10);
      target.innerHTML = leaderboardList(rows, ctx.user?.id);
    } catch (err) { target.innerHTML = `<p class="empty">Couldn't load the leaderboard: ${err.message}</p>`; }
  };
  root.querySelectorAll('[data-scope]').forEach((tab) => tab.addEventListener('click', () => {
    scope = tab.dataset.scope;
    root.querySelectorAll('[data-scope]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    load();
  }));
  load();

  const channel = supabase.channel('board-scores')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'scores' }, debounce(load, 300))
    .subscribe();
  return () => supabase.removeChannel(channel);
}
