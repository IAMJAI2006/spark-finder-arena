import { api } from '../lib/api.js';
import { industry, levelInfo } from '../lib/data.js';
import { topbar, bindTopbar, esc, sleep, toast, questionHead, optionButtons, leaderboardList, confetti, loading } from '../lib/ui.js';
import { sound } from '../lib/sound.js';

const KEYS = { 1: 0, 2: 1, 3: 2, 4: 3, a: 0, b: 1, c: 2, d: 3 };

export function mount(root, ctx) {
  let alive = true;
  let raf = 0;
  const s = { run: null, offset: 0, q: null, score: 0, streak: 0, busy: false, finished: false, lastTick: null };
  const serverNow = () => Date.now() + s.offset;
  const onKey = (e) => { const i = KEYS[e.key?.toLowerCase()]; if (i !== undefined) choose(i); };

  root.innerHTML = `<div class="screen solo">${topbar(ctx, { back: true, title: 'Spark Run' })}<div id="stage">${loading('Charging up your Spark Run…')}</div></div>`;
  bindTopbar(root);
  const stage = root.querySelector('#stage');
  start();

  async function start() {
    try {
      const run = await api.startRun();
      if (!alive) return;
      s.offset = Date.parse(run.server_now) - Date.now();
      s.run = run;
      await countdown(Date.parse(run.starts_at));
      if (!alive) return;
      renderPlay();
      showQuestion(run.question);
      loop();
    } catch (err) {
      if (!alive) return;
      stage.innerHTML = `<div class="center-stage"><p class="big-emoji">😵</p><h2>Couldn't start the run</h2>
        <p class="muted">${esc(err.message)}</p><button class="btn btn-primary" data-retry>Try again</button></div>`;
      stage.querySelector('[data-retry]').onclick = () => { stage.innerHTML = loading('Charging up…'); start(); };
    }
  }

  async function countdown(startsAt) {
    stage.innerHTML = `<div class="center-stage countdown"><p class="eyebrow">GET READY</p><div class="count" id="count">3</div>
      <p class="muted">Answer fast for bonus points. Keep a streak going for even more!</p></div>`;
    const el = stage.querySelector('#count');
    let shown = null;
    while (alive) {
      const left = Math.ceil((startsAt - serverNow()) / 1000);
      if (left <= 0) break;
      if (left !== shown) {
        shown = left;
        el.textContent = left;
        el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
        sound.tick();
      }
      await sleep(80);
    }
    sound.go();
  }

  function renderPlay() {
    stage.innerHTML = `<div class="hud">
        <div class="hud-score"><small>SCORE</small><b id="score">0</b><span id="gain" class="gain"></span></div>
        <div class="hud-streak" id="streak" hidden>🔥 <b>×0</b></div>
        <div class="hud-time"><small>TIME</small><b id="time">60</b></div>
      </div>
      <div class="timebar"><i id="bar"></i></div>
      <article class="qcard" id="qcard" aria-live="polite"></article>`;
    window.addEventListener('keydown', onKey);
  }

  function showQuestion(q) {
    s.q = q;
    const card = stage.querySelector('#qcard');
    card.className = `qcard ${q.kind === 'ai' ? 'is-ai' : ''}`;
    void card.offsetWidth;
    card.classList.add('enter');
    card.innerHTML = `${questionHead(q)}
      <h2 class="prompt">${esc(q.prompt)}</h2>
      <div class="options">${optionButtons(q.options)}</div>
      <p class="explain" id="explain" hidden></p>`;
    card.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => choose(Number(b.dataset.choice))));
  }

  function loop() {
    const tick = () => {
      if (!alive || s.finished) return;
      const left = Math.max(0, Date.parse(s.run.ends_at) - serverNow());
      const secs = Math.ceil(left / 1000);
      const bar = stage.querySelector('#bar');
      const time = stage.querySelector('#time');
      if (bar) { bar.style.transform = `scaleX(${Math.min(1, left / 60000)})`; bar.classList.toggle('low', left < 10000); }
      if (time) time.textContent = secs;
      if (secs <= 5 && secs > 0 && secs !== s.lastTick) { s.lastTick = secs; sound.tick(); }
      if (left <= 0 && !s.busy) return finish();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  async function choose(i) {
    if (s.busy || s.finished || !s.q || i >= s.q.options.length) return;
    s.busy = true;
    const card = stage.querySelector('#qcard');
    const buttons = [...card.querySelectorAll('.opt')];
    buttons.forEach((b) => { b.disabled = true; });
    buttons[i].classList.add('picked');
    try {
      const res = await api.answerRun(s.run.run_id, i);
      if (!alive) return;
      if (res.correct === undefined) { s.busy = false; return finish(); } // the server says time is up
      buttons.forEach((b, j) => b.classList.add(j === res.answer ? 'correct' : j === i ? 'wrong' : 'dim'));
      const explain = card.querySelector('#explain');
      explain.hidden = false;
      explain.innerHTML = `<b>${res.correct ? 'Correct!' : 'Not quite.'}</b> ${esc(res.explanation)}`;
      setScore(res);
      if (res.correct) sound.correct(); else sound.wrong();
      await sleep(res.correct ? 950 : 1900);
      if (!alive) return;
      s.busy = false;
      if (res.next && serverNow() < Date.parse(s.run.ends_at)) showQuestion(res.next);
      else finish();
    } catch (err) {
      s.busy = false;
      buttons.forEach((b) => { b.disabled = false; });
      buttons[i].classList.remove('picked');
      toast(`Connection hiccup, tap again: ${err.message}`, 'warn');
    }
  }

  function setScore(res) {
    s.score = res.score;
    s.streak = res.streak;
    stage.querySelector('#score').textContent = s.score.toLocaleString();
    const gain = stage.querySelector('#gain');
    gain.textContent = res.points ? `+${res.points}` : '';
    gain.classList.remove('show'); void gain.offsetWidth;
    if (res.points) gain.classList.add('show');
    const streak = stage.querySelector('#streak');
    streak.hidden = s.streak < 2;
    streak.querySelector('b').textContent = `×${s.streak}`;
  }

  async function finish() {
    if (s.finished || !s.run) return;
    s.finished = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
    stage.innerHTML = loading('Time! Counting your sparks…');
    try {
      const prevLevel = levelInfo(ctx.profile.xp).level;
      const [result] = await Promise.all([api.finishRun(s.run.run_id), sleep(500)]);
      await ctx.refreshProfile().catch(() => {});
      const rows = await api.leaderboard(null, 10).catch(() => []);
      if (alive) renderResults(result, rows, prevLevel);
    } catch (err) {
      if (!alive) return;
      stage.innerHTML = `<div class="center-stage"><h2>Couldn't save your run</h2><p class="muted">${esc(err.message)}</p>
        <button class="btn btn-primary" data-retry>Try again</button></div>`;
      stage.querySelector('[data-retry]').onclick = () => { s.finished = false; finish(); };
    }
  }

  function renderResults(r, rows, prevLevel) {
    const p = ctx.profile;
    const lv = levelInfo(p.xp);
    const m = r.match;
    stage.innerHTML = `<section class="results">
      <p class="eyebrow">SPARK RUN COMPLETE</p>
      <div class="final-score">${r.score.toLocaleString()}<small>points</small></div>
      ${r.is_best ? '<p class="pill">🎉 New personal best!</p>' : ''}
      <div class="stats">
        <div><b>${r.correct}/${r.answered}</b><span>Correct</span></div>
        <div><b>🔥 ${r.best_streak}</b><span>Best streak</span></div>
        <div><b>#${r.rank}</b><span>All-time rank</span></div>
        <div><b>+${r.xp_gained}</b><span>XP earned</span></div>
      </div>
      ${m ? `<div class="panel match">
        <p class="eyebrow">${m.ai ? '✨ YOUR AI CAREER MATCH' : 'YOUR CAREER MATCH'}</p>
        <div class="match-row"><span class="match-icon">${m.icon}</span>
          <div><h2>${esc(m.role_name)}</h2><p class="muted">${esc(m.archetype)} · ${esc(industry(m.industry).name)}</p></div></div>
        <p>${esc(m.message)}</p></div>` : ''}
      <div class="panel">
        <div class="panel-head"><h2>${lv.level > prevLevel ? `⬆️ Level up! Level ${lv.level}` : `Level ${lv.level}`}</h2><span class="muted">${p.xp.toLocaleString()} XP</span></div>
        <div class="xpbar"><i style="width:${lv.progress * 100}%"></i></div>
        ${r.new_badges?.length ? `<div class="new-badges">${r.new_badges.map((b) => {
          const ind = industry(b);
          return `<span class="ind-chip" style="--c:${ind.color}">${ind.icon} ${esc(ind.name)} badge unlocked!</span>`;
        }).join('')}</div>` : ''}
      </div>
      <div class="panel"><div class="panel-head"><h2>🏆 All-time top 10</h2><a href="#/board">Live board →</a></div>
        ${leaderboardList(rows, ctx.user.id)}</div>
      <div class="row"><button class="btn btn-primary" data-again>▶ Play again</button><a class="btn btn-ghost" href="#/">Home</a></div>
    </section>`;
    stage.querySelector('[data-again]').onclick = () => ctx.rerender();
    const chipLevel = root.querySelector('.me-chip small');
    if (chipLevel) chipLevel.textContent = `Lv ${lv.level}`;
    if (r.is_best || r.rank <= 3) { confetti(); sound.fanfare(); }
  }

  return () => {
    alive = false;
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
  };
}
