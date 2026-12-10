import { supabase } from '../lib/supabase.js';
import { api, startOfToday } from '../lib/api.js';
import { INDUSTRIES } from '../lib/data.js';
import { topbar, bindTopbar, leaderboardList, loading, toast } from '../lib/ui.js';
import { debounce } from '../lib/room.js';

export function mount(root, ctx) {
  root.innerHTML = `<div class="screen home">
    ${topbar(ctx)}
    <section class="hero">
      <div class="planet-wrap" aria-hidden="true">
        <div class="planet"><div class="ring"></div></div>
        <div class="orbit">${Object.values(INDUSTRIES).map((ind, i) => `<span style="--i:${i}"><b>${ind.icon}</b></span>`).join('')}</div>
      </div>
      <div class="hero-copy">
        <p class="eyebrow"><span class="dot"></span> LIVE CAREER QUIZ · SINGAPORE</p>
        <h1>Find your spark.<br><span>Beat the room.</span></h1>
        <p class="lead">93 questions about 27 real careers, from rocket engineers to nurses. 60 seconds on the clock and one live leaderboard for everyone here.</p>
      </div>
    </section>
    <section class="actions">
      <a class="btn btn-primary btn-xl" href="#/solo"><span>▶ Play a Spark Run</span><small>60-second solo challenge</small></a>
      <form class="join-form" aria-label="Join a party room">
        <input name="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="CODE" aria-label="4-letter room code" />
        <button class="btn btn-secondary" type="submit">Join party</button>
      </form>
      <div class="row">
        <a class="btn btn-ghost" href="#/host">📺 Host a party</a>
        <a class="btn btn-ghost" href="#/board">🏆 Leaderboard</a>
      </div>
    </section>
    <section class="panel">
      <div class="panel-head"><h2>Today's top sparks</h2><a href="#/board">See all →</a></div>
      <div id="mini-board">${loading('')}</div>
    </section>
    <footer class="foot">A sequel to <b>Spark Finder</b>, the 3D career planet · Built with Supabase</footer>
  </div>`;
  bindTopbar(root);

  const input = root.querySelector('input[name=code]');
  input.addEventListener('input', () => { input.value = input.value.toUpperCase().replace(/[^A-Z]/g, ''); });
  root.querySelector('.join-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!/^[A-Z]{4}$/.test(input.value)) return toast('Room codes are 4 letters, like KMPX.', 'warn');
    location.hash = `#/join/${input.value}`;
  });

  const target = root.querySelector('#mini-board');
  const load = async () => {
    try {
      const rows = await api.leaderboard(startOfToday(), 5);
      target.innerHTML = leaderboardList(rows, ctx.user?.id, { empty: 'No scores yet today. Play a Spark Run to take the top spot!' });
    } catch (err) { target.innerHTML = `<p class="empty">Couldn't load the leaderboard: ${err.message}</p>`; }
  };
  load();
  // Postgres Changes: a new score anywhere refreshes this board.
  const channel = supabase.channel('home-scores')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'scores' }, debounce(load, 300))
    .subscribe();
  return () => supabase.removeChannel(channel);
}
