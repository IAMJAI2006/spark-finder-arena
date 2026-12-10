import { api } from '../lib/api.js';
import { connectRoom, debounce } from '../lib/room.js';
import { OPTION_STYLES } from '../lib/data.js';
import { esc, toast, loading, avatar, questionHead, optionButtons, topbar, bindTopbar, confetti } from '../lib/ui.js';
import { sound } from '../lib/sound.js';

const REACTIONS = ['🔥', '😂', '👏', '😮', '💡'];

export function mount(root, ctx, [rawCode]) {
  if (!rawCode) return codeEntry(root, ctx);
  const code = rawCode.toUpperCase();
  let cleanup = null;
  let alive = true;
  root.innerHTML = `<div class="screen">${loading(`Joining room ${code}…`)}</div>`;
  api.joinRoom(code)
    .then(() => { if (alive) cleanup = playerRoom(root, ctx, code); })
    .catch((err) => {
      if (!alive) return;
      root.innerHTML = `<div class="screen">${topbar(ctx, { back: true })}<div class="center-stage">
        <p class="big-emoji">🔎</p><h2>Couldn't join ${esc(code)}</h2><p class="muted">${esc(err.message)}</p>
        <a class="btn btn-primary" href="#/join">Try another code</a></div></div>`;
      bindTopbar(root);
    });
  return () => { alive = false; cleanup?.(); };
}

function codeEntry(root, ctx) {
  root.innerHTML = `<div class="screen">${topbar(ctx, { back: true, title: 'Join a party' })}
    <div class="center-stage"><p class="eyebrow">ENTER THE CODE ON THE BIG SCREEN</p>
      <form class="join-form big"><input name="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="CODE" aria-label="4-letter room code" autofocus />
      <button class="btn btn-primary" type="submit">Join</button></form></div></div>`;
  bindTopbar(root);
  const input = root.querySelector('input');
  input.addEventListener('input', () => { input.value = input.value.toUpperCase().replace(/[^A-Z]/g, ''); });
  root.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!/^[A-Z]{4}$/.test(input.value)) return toast('Room codes are 4 letters.', 'warn');
    location.hash = `#/join/${input.value}`;
  });
}

function playerRoom(root, ctx, code) {
  let alive = true;
  let raf = 0;
  let room = null;
  let players = [];
  let online = new Map();
  let viewKey = '';
  let myChoice = { round: 0, choice: null };
  let fallbackRevealRound = 0;
  let soundRound = 0;
  let lastReaction = 0;
  const me = () => players.find((p) => p.user_id === ctx.user.id);

  root.innerHTML = `<div class="screen player">
    <header class="topbar"><a class="icon-btn" href="#/" aria-label="Leave room">←</a>
      <span class="topbar-title">Room <b>${code}</b></span>
      <span class="conn" id="conn">● connecting</span></header>
    <main id="pstage">${loading('Connecting…')}</main>
    <nav class="react-bar" aria-label="Send a reaction to the big screen">${REACTIONS.map((r) => `<button data-react="${r}" aria-label="React ${r}">${r}</button>`).join('')}</nav>
  </div>`;
  const stage = root.querySelector('#pstage');
  const connEl = root.querySelector('#conn');

  const loadPlayers = async () => {
    try { players = await api.getRoomPlayers(code); } catch { return; }
    if (!alive) return;
    if (room?.status === 'reveal' || room?.status === 'finished' || room?.status === 'lobby') viewKey = ''; // scores changed: redraw
    render();
  };

  const conn = connectRoom(code, ctx.profile, 'player', {
    onRoom: (r) => {
      room = { ...room, ...r };
      render();
      if (r.status === 'reveal' || r.status === 'finished') loadPlayers(); // fresh scores right away
    },
    onPlayers: debounce(loadPlayers, 150),
    onPresence: (map) => { online = map; const n = stage.querySelector('#online'); if (n) n.textContent = onlineCount(); },
    onStatus: (status) => { connEl.textContent = status === 'SUBSCRIBED' ? '● live' : '● reconnecting'; connEl.classList.toggle('ok', status === 'SUBSCRIBED'); },
    onReady: async () => {
      try { room = await api.getRoom(code); await loadPlayers(); } catch (err) { toast(err.message, 'warn'); }
    },
  });
  const onlineCount = () => [...online.values()].filter((m) => m.role !== 'host').length;

  // Broadcast: reactions fly across the host's screen without touching the database.
  root.querySelector('.react-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-react]');
    if (!btn) return;
    const now = Date.now();
    if (now - lastReaction < 600) return;
    lastReaction = now;
    conn.send('reaction', { emoji: btn.dataset.react, name: ctx.profile.display_name });
    btn.classList.remove('sent'); void btn.offsetWidth; btn.classList.add('sent');
    sound.tap();
  });

  function render() {
    if (!room || !alive) return;
    const key = `${room.status}:${room.round}:${myChoice.round === room.round ? 'locked' : 'open'}`;
    if (key === viewKey) return;
    viewKey = key;
    clearInterval(raf);
    if (room.status === 'lobby') renderLobby();
    else if (room.status === 'question') renderQuestion();
    else if (room.status === 'reveal') renderReveal();
    else renderFinished();
  }

  function renderLobby() {
    const p = me() ?? ctx.profile;
    stage.innerHTML = `<div class="center-stage">
      ${avatar(p, 'xl')}
      <h1>You're in, ${esc(p.display_name)}!</h1>
      <p class="lead">Watch the big screen. The host starts the game.</p>
      <p class="muted"><b id="online">${onlineCount()}</b> explorers connected · ${players.length} joined</p>
      <p class="muted tiny">Tap the emoji below to cheer on the big screen.</p>
    </div>`;
  }

  function renderQuestion() {
    const q = room.question;
    const locked = myChoice.round === room.round || me()?.answered_round === room.round;
    stage.innerHTML = `<section class="p-question">
      <div class="p-q-top"><span class="round-pill">Round ${q.round}/${q.total}</span><b class="p-secs" id="secs"></b></div>
      ${questionHead(q)}
      <h2 class="prompt">${esc(q.prompt)}</h2>
      ${locked
        ? `<div class="locked"><p class="big-emoji">⏳</p><h2>Locked in!</h2>
           ${myChoice.choice !== null ? `<p class="muted">You picked <span class="shape-badge" style="--c:${OPTION_STYLES[myChoice.choice].color}">${OPTION_STYLES[myChoice.choice].shape}</span> ${esc(q.options[myChoice.choice])}</p>` : ''}
           <p class="muted">Waiting for everyone else…</p></div>`
        : `<div class="options">${optionButtons(q.options, { big: true })}</div>`}
    </section>`;
    stage.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => answer(Number(b.dataset.choice))));
    const secsEl = stage.querySelector('#secs');
    const tick = () => {
      if (!alive || room.status !== 'question') return clearInterval(raf);
      const left = Date.parse(room.round_ends_at) - conn.serverNow();
      secsEl.textContent = `${Math.max(0, Math.ceil(left / 1000))}s`;
      // If the host's screen dropped, any player can reveal once the timer is well past.
      if (left < -4000 && fallbackRevealRound !== room.round) {
        fallbackRevealRound = room.round;
        api.revealRound(code).catch(() => {});
      }
    };
    raf = setInterval(tick, 250);
    tick();
  }

  async function answer(choice) {
    if (myChoice.round === room.round) return;
    const round = room.round;
    myChoice = { round, choice };
    stage.querySelectorAll('.opt').forEach((b) => { b.disabled = true; });
    stage.querySelector(`[data-choice="${choice}"]`)?.classList.add('picked');
    sound.tap();
    try {
      const res = await api.answerRound(code, choice);
      if (!res.locked) {
        myChoice = { round: 0, choice: null };
        toast(res.reason === 'too_late' ? 'Too late for this one!' : 'This round is closed.', 'warn');
        viewKey = '';
        return render();
      }
      conn.send('answered', { user_id: ctx.user.id });
      render();
    } catch (err) {
      myChoice = { round: 0, choice: null };
      viewKey = '';
      render();
      toast(err.message, 'warn');
    }
  }

  function renderReveal() {
    const q = room.question;
    const rv = room.reveal ?? { answer: 0, explanation: '' };
    const mine = me();
    const answeredThisRound = myChoice.round === room.round || mine?.answered_round === room.round;
    // The rooms update can arrive before the scores update, so trust the local pick when we have it.
    const correct = myChoice.round === room.round ? myChoice.choice === rv.answer : answeredThisRound && mine?.last_correct === true;
    const playSound = soundRound !== room.round;
    soundRound = room.round;
    const rank = players.findIndex((p) => p.user_id === ctx.user.id) + 1;
    stage.innerHTML = `<section class="p-reveal ${correct ? 'good' : 'bad'}">
      <p class="big-emoji">${correct ? '🎉' : answeredThisRound ? '💪' : '⏰'}</p>
      <h1>${correct ? 'Correct!' : answeredThisRound ? 'Not this time' : 'Out of time'}</h1>
      ${correct && mine?.last_correct ? `<p class="plus big">+${mine.last_points}</p>` : ''}
      <div class="panel">
        <p class="eyebrow">THE ANSWER</p>
        <h2><span class="shape-badge" style="--c:${OPTION_STYLES[rv.answer].color}">${OPTION_STYLES[rv.answer].shape}</span> ${esc(q.options[rv.answer])}</h2>
        <p>${esc(rv.explanation)}</p>
      </div>
      <div class="stats two"><div><b>${(mine?.score ?? 0).toLocaleString()}</b><span>Your score</span></div>
        <div><b>${rank ? `#${rank}` : '–'}</b><span>of ${players.length}</span></div></div>
    </section>`;
    if (playSound) { if (correct) sound.correct(); else sound.wrong(); }
  }

  function renderFinished() {
    const mine = me();
    const rank = players.findIndex((p) => p.user_id === ctx.user.id) + 1;
    stage.innerHTML = `<section class="center-stage">
      <p class="eyebrow">GAME OVER</p>
      <p class="big-emoji">${rank === 1 ? '🏆' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : '⭐'}</p>
      <h1>${rank ? `You finished #${rank}` : 'Thanks for playing!'}</h1>
      <p class="lead">${(mine?.score ?? 0).toLocaleString()} points · XP added to your explorer</p>
      <div class="row"><a class="btn btn-primary" href="#/solo">▶ Try a solo Spark Run</a><a class="btn btn-ghost" href="#/">Home</a></div>
    </section>`;
    if (rank && rank <= 3) { confetti(); sound.fanfare(); }
    ctx.refreshProfile().catch(() => {});
  }

  return () => { alive = false; clearInterval(raf); conn.leave(); };
}
