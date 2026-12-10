import QRCode from 'qrcode';
import { api } from '../lib/api.js';
import { connectRoom, debounce } from '../lib/room.js';
import { OPTION_STYLES } from '../lib/data.js';
import { esc, toast, loading, logo, avatar, questionHead, floatEmoji, confetti, bindTopbar } from '../lib/ui.js';
import { sound } from '../lib/sound.js';

export function mount(root, ctx, [code]) {
  if (code) return hostRoom(root, ctx, code);
  let alive = true;
  root.innerHTML = `<div class="screen">${loading('Creating your party room…')}</div>`;
  api.createRoom(8)
    .then((newCode) => { if (alive) { history.replaceState(null, '', `#/host/${newCode}`); ctx.rerender(); } })
    .catch((err) => {
      if (!alive) return;
      root.innerHTML = `<div class="screen"><div class="center-stage"><h2>Couldn't create a room</h2><p class="muted">${esc(err.message)}</p>
        <a class="btn btn-primary" href="#/">Back home</a></div></div>`;
    });
  return () => { alive = false; };
}

function hostRoom(root, ctx, code) {
  let alive = true;
  let raf = 0;
  let room = null;
  let players = [];
  let online = new Map();
  let viewKey = '';
  let revealedRound = 0;
  let busy = false;
  let endArmed = false;
  const joinUrl = `${location.origin}${location.pathname}#/join/${code}`;
  const shortUrl = `${location.host}${location.pathname}`.replace(/\/$/, '');

  root.innerHTML = `<div class="screen host">
    <header class="host-bar">
      <a class="brand" href="#/">${logo}<span>Spark Finder <b>Arena</b></span></a>
      <div class="host-code-chip">Room <b>${code}</b></div>
      <div class="host-bar-actions">
        <span class="conn" id="conn">● connecting</span>
        <button class="icon-btn" data-action="mute" aria-label="Toggle sound">${sound.muted ? '🔇' : '🔊'}</button>
        <button class="btn btn-ghost small" data-end>End game</button>
      </div>
    </header>
    <main id="host-stage">${loading('Opening the room…')}</main>
    <div class="reaction-layer" id="reactions" aria-hidden="true"></div>
  </div>`;
  bindTopbar(root);
  const stage = root.querySelector('#host-stage');
  const reactions = root.querySelector('#reactions');
  const connEl = root.querySelector('#conn');

  root.querySelector('[data-end]').addEventListener('click', async (e) => {
    if (!endArmed) { endArmed = true; e.target.textContent = 'Tap again to end'; setTimeout(() => { endArmed = false; e.target.textContent = 'End game'; }, 3000); return; }
    try { await api.endRoom(code); } catch (err) { toast(err.message, 'warn'); }
  });

  const loadPlayers = async () => {
    try { players = await api.getRoomPlayers(code); } catch { return; }
    if (alive) render();
  };

  const conn = connectRoom(code, ctx.profile, 'host', {
    onRoom: (r) => {
      room = { ...room, ...r };
      render();
      if (r.status === 'reveal' || r.status === 'finished') loadPlayers();
    },
    onPlayers: debounce(loadPlayers, 120),
    onPresence: (map) => { online = map; render(); },
    onReaction: (p) => { if (typeof p?.emoji === 'string' && p.emoji.length <= 8) { floatEmoji(reactions, p.emoji, p.name); sound.pop(); } },
    onAnswered: (p) => { stage.querySelector(`[data-pid="${p?.user_id}"]`)?.classList.add('done'); sound.pop(); },
    onStatus: (status) => {
      connEl.textContent = status === 'SUBSCRIBED' ? '● live' : '● reconnecting';
      connEl.classList.toggle('ok', status === 'SUBSCRIBED');
    },
    onReady: () => refresh(),
  });

  async function refresh() {
    try {
      const r = await api.getRoom(code);
      if (!alive) return;
      if (!r) { stage.innerHTML = `<div class="center-stage"><h2>Room ${code} not found</h2><a class="btn btn-primary" href="#/host">Create a new room</a></div>`; return; }
      if (r.host_id !== ctx.user.id) { location.replace(`#/join/${code}`); return; }
      room = r;
      await loadPlayers();
    } catch (err) { toast(err.message, 'warn'); }
  }

  // Ask OpenAI (via the room-riddle Edge Function) to write the final round. Best effort.
  api.roomRiddle(code).then((res) => { if (alive && res?.ok && !res.already) toast('✨ AI wrote a Spark Riddle for the final round', 'ok'); });

  async function advance() {
    if (busy || !room) return;
    busy = true;
    try { await api.nextRound(code); sound.go(); } catch (err) { toast(err.message, 'warn'); }
    busy = false;
  }

  async function reveal() {
    if (!room || room.status !== 'question' || revealedRound === room.round) return;
    revealedRound = room.round;
    try { await api.revealRound(code); } catch (err) { revealedRound = 0; toast(err.message, 'warn'); }
  }

  const onKey = (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && stage.querySelector('[data-next]:not([disabled])')) { e.preventDefault(); advance(); }
  };
  window.addEventListener('keydown', onKey);

  function render() {
    if (!room || !alive) return;
    const key = `${room.status}:${room.round}`;
    if (key !== viewKey) {
      viewKey = key;
      clearInterval(raf);
      if (room.status === 'lobby') renderLobby();
      else if (room.status === 'question') renderQuestion();
      else if (room.status === 'reveal') renderReveal();
      else renderFinished();
    }
    updateLive();
  }

  function playerChip(p) {
    const here = online.has(p.user_id);
    const done = room.status === 'question' && p.answered_round === room.round;
    return `<span class="p-chip ${here ? '' : 'away'} ${done ? 'done' : ''}" data-pid="${p.user_id}">${avatar(p, 'sm')}<span>${esc(p.display_name)}</span></span>`;
  }

  function updateLive() {
    const cloud = stage.querySelector('#cloud');
    if (cloud) cloud.innerHTML = players.length ? players.map(playerChip).join('') : '<p class="empty">Waiting for explorers to join…</p>';
    const count = stage.querySelector('#pcount');
    if (count) count.textContent = players.length;
    const start = stage.querySelector('[data-next]');
    if (start && room.status === 'lobby') start.disabled = players.length === 0;
    if (room.status === 'question') {
      const answered = players.filter((p) => p.answered_round === room.round).length;
      const el = stage.querySelector('#answered');
      if (el) el.textContent = `${answered} / ${players.length} answered`;
      if (players.length && answered >= players.length) reveal();
    }
    if (room.status === 'reveal' || room.status === 'finished') {
      const st = stage.querySelector('#standings');
      if (st) st.innerHTML = standings(room.status === 'finished' ? players.length : 5);
    }
  }

  function renderLobby() {
    stage.innerHTML = `<section class="lobby">
      <div class="panel lobby-join">
        <p class="eyebrow">JOIN ON YOUR PHONE</p>
        <canvas id="qr" width="240" height="240" aria-label="QR code to join room ${code}"></canvas>
        <p class="join-url">${esc(shortUrl)}</p>
        <p class="muted">Scan, or open the site, tap <b>Join party</b> and enter</p>
        <div class="giant-code">${code}</div>
      </div>
      <div class="panel lobby-players">
        <div class="panel-head"><h2>Explorers <span class="count-pill" id="pcount">0</span></h2><span class="muted live"><span class="dot"></span> Presence</span></div>
        <div class="player-cloud" id="cloud"></div>
        <button class="btn btn-primary btn-xl" data-next disabled>Start the game ▶</button>
        <p class="muted tiny">${room.total_rounds} rounds · ${room.round_seconds} seconds each · Faster answers score more · The last round can be an AI-written Spark Riddle ✨</p>
      </div>
    </section>`;
    QRCode.toCanvas(stage.querySelector('#qr'), joinUrl, { width: 240, margin: 1, color: { dark: '#15364d', light: '#ffffff' } }).catch(() => {});
    stage.querySelector('[data-next]').addEventListener('click', advance);
  }

  function renderQuestion() {
    const q = room.question;
    stage.innerHTML = `<section class="host-question">
      <div class="hq-top">
        <span class="round-pill">Round ${q.round} / ${q.total}</span>
        ${questionHead(q)}
        <div class="ring" aria-label="Seconds left"><svg viewBox="0 0 100 100"><circle class="track" cx="50" cy="50" r="44"/><circle class="prog" id="ring" cx="50" cy="50" r="44"/></svg><b id="secs">${room.round_seconds}</b></div>
      </div>
      <h1 class="host-prompt">${esc(q.prompt)}</h1>
      <div class="host-options">${q.options.map((o, i) => `<div class="hopt" style="--c:${OPTION_STYLES[i].color}"><span class="shape">${OPTION_STYLES[i].shape}</span><span>${esc(o)}</span></div>`).join('')}</div>
      <div class="hq-bottom">
        <div class="player-cloud compact" id="cloud"></div>
        <div class="hq-actions"><b id="answered">0 answered</b><button class="btn btn-ghost small" data-reveal>Reveal now</button></div>
      </div>
    </section>`;
    stage.querySelector('[data-reveal]').addEventListener('click', reveal);
    const ring = stage.querySelector('#ring');
    const secsEl = stage.querySelector('#secs');
    const total = room.round_seconds * 1000;
    let lastSec = null;
    const tick = () => {
      if (!alive || room.status !== 'question') return clearInterval(raf);
      const left = Math.max(0, Date.parse(room.round_ends_at) - conn.serverNow());
      const secs = Math.ceil(left / 1000);
      ring.style.strokeDashoffset = String(276.5 * (1 - Math.min(1, left / total)));
      ring.classList.toggle('low', left < 5000);
      secsEl.textContent = secs;
      if (secs <= 5 && secs !== lastSec && secs > 0) { lastSec = secs; sound.tick(); }
      if (left <= 0) { clearInterval(raf); reveal(); }
    };
    // setInterval (not requestAnimationFrame) keeps the timer honest even if the host tab is in the background.
    raf = setInterval(tick, 200);
    tick();
  }

  function standings(limit) {
    const medal = ['🥇', '🥈', '🥉'];
    return `<ol class="board">${players.slice(0, limit).map((p, i) => `<li>
      <span class="rank">${medal[i] ?? i + 1}</span>${avatar(p, 'sm')}<span class="name">${esc(p.display_name)}</span>
      ${room.status === 'reveal' && p.last_points ? `<span class="plus">+${p.last_points}</span>` : ''}
      <span class="pts">${p.score.toLocaleString()}</span></li>`).join('')}</ol>`;
  }

  function renderReveal() {
    const q = room.question;
    const rv = room.reveal ?? { counts: [], answer: 0, explanation: '' };
    const max = Math.max(1, ...rv.counts);
    const last = room.round >= room.total_rounds;
    stage.innerHTML = `<section class="host-reveal">
      <div class="hq-top"><span class="round-pill">Round ${q.round} / ${q.total}</span>${questionHead(q)}</div>
      <h1 class="host-prompt small">${esc(q.prompt)}</h1>
      <div class="reveal-grid">
        <div class="bars">${q.options.map((o, i) => `<div class="bar ${i === rv.answer ? 'right' : 'wrong'}" style="--c:${OPTION_STYLES[i].color}">
          <b>${rv.counts[i] ?? 0}</b><i style="height:${((rv.counts[i] ?? 0) / max) * 100}%"></i>
          <span>${OPTION_STYLES[i].shape} ${i === rv.answer ? '✓' : ''}</span></div>`).join('')}</div>
        <div class="panel explain-box">
          <p class="eyebrow">THE ANSWER</p>
          <h2><span class="shape-badge" style="--c:${OPTION_STYLES[rv.answer].color}">${OPTION_STYLES[rv.answer].shape}</span> ${esc(q.options[rv.answer])}</h2>
          <p>${esc(rv.explanation)}</p>
          <p class="muted tiny">${rv.answered} of ${players.length} answered</p>
        </div>
        <div class="panel"><div class="panel-head"><h2>Top explorers</h2></div><div id="standings"></div></div>
      </div>
      <button class="btn btn-primary btn-xl" data-next>${last ? 'Final results 🏁' : 'Next question ▶'}</button>
    </section>`;
    stage.querySelector('[data-next]').addEventListener('click', advance);
    sound.correct();
  }

  function renderFinished() {
    const top = players.slice(0, 3);
    const order = [1, 0, 2].filter((i) => top[i]);
    stage.innerHTML = `<section class="finished">
      <p class="eyebrow">GAME OVER</p><h1>The brightest sparks</h1>
      <div class="podium">${order.map((i) => `<div class="step s${i + 1}">${avatar(top[i], 'lg')}<b>${esc(top[i].display_name)}</b>
        <span>${top[i].score.toLocaleString()}</span><div class="block">${i + 1}</div></div>`).join('')}</div>
      <div class="panel"><div id="standings"></div></div>
      <div class="row"><a class="btn btn-primary" href="#/host">New game</a><a class="btn btn-ghost" href="#/board">Solo leaderboard</a></div>
    </section>`;
    confetti(); sound.fanfare();
  }

  return () => {
    alive = false;
    clearInterval(raf);
    window.removeEventListener('keydown', onKey);
    conn.leave();
  };
}
