import { industry, levelInfo, OPTION_STYLES, KIND_LABELS } from './data.js';
import { sound } from './sound.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let toastTimer;
export function toast(message, kind = 'info') {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 3200);
}

export const logo = `<svg class="logo" viewBox="0 0 40 40" aria-hidden="true"><ellipse cx="20" cy="20" rx="17" ry="8" transform="rotate(-35 20 20)"/><circle cx="20" cy="20" r="5"/></svg>`;

export function avatar(p, size = 'md') {
  return `<span class="avatar ${size}" style="--ring:${esc(p?.color ?? '#e9f587')}">${esc(p?.avatar ?? '🧑‍🚀')}</span>`;
}

export function topbar(ctx, { back = false, title = '' } = {}) {
  const p = ctx.profile;
  const lv = p ? levelInfo(p.xp).level : 1;
  return `<header class="topbar">
    ${back ? `<a class="icon-btn" href="#/" aria-label="Back to home">←</a>` : `<a class="brand" href="#/">${logo}<span>Spark Finder <b>Arena</b></span></a>`}
    ${title ? `<span class="topbar-title">${esc(title)}</span>` : ''}
    <div class="topbar-actions">
      <button class="icon-btn" data-action="mute" aria-label="${sound.muted ? 'Turn sound on' : 'Turn sound off'}">${sound.muted ? '🔇' : '🔊'}</button>
      ${p ? `<a class="me-chip" href="#/me" aria-label="My explorer profile">${avatar(p, 'sm')}<span>${esc(p.display_name)}</span><small>Lv ${lv}</small></a>` : ''}
    </div>
  </header>`;
}

/** Wires up the mute button that topbar() renders. */
export function bindTopbar(root) {
  root.querySelector('[data-action="mute"]')?.addEventListener('click', (e) => {
    sound.toggle();
    e.currentTarget.textContent = sound.muted ? '🔇' : '🔊';
    e.currentTarget.setAttribute('aria-label', sound.muted ? 'Turn sound on' : 'Turn sound off');
  });
}

export function industryChip(id) {
  const ind = industry(id);
  return `<span class="ind-chip" style="--c:${ind.color}">${ind.icon} ${esc(ind.name)}</span>`;
}

export function questionHead(q) {
  return `<div class="q-head">${industryChip(q.industry)}<span class="kind ${q.kind === 'ai' ? 'ai' : ''}">${esc(KIND_LABELS[q.kind] ?? 'Question')}</span></div>`;
}

export function optionButtons(options, { big = false } = {}) {
  return options.map((text, i) => {
    const s = OPTION_STYLES[i];
    return `<button class="opt ${big ? 'big' : ''}" data-choice="${i}" style="--c:${s.color}" aria-label="Option ${s.label}: ${esc(text)}">
      <span class="shape" aria-hidden="true">${s.shape}</span><span class="opt-text">${esc(text)}</span>
    </button>`;
  }).join('');
}

export function leaderboardList(rows, meId, { empty = 'No scores yet. Be the first spark!' } = {}) {
  if (!rows?.length) return `<p class="empty">${esc(empty)}</p>`;
  const medal = ['🥇', '🥈', '🥉'];
  return `<ol class="board">${rows.map((r, i) => `
    <li class="${r.user_id === meId ? 'me' : ''}">
      <span class="rank">${medal[Number(r.rank ?? i + 1) - 1] ?? r.rank ?? i + 1}</span>
      ${avatar(r, 'sm')}
      <span class="name">${esc(r.display_name)}${r.user_id === meId ? ' <em>(you)</em>' : ''}</span>
      <span class="pts">${Number(r.score).toLocaleString()}</span>
    </li>`).join('')}</ol>`;
}

export function confetti(container = document.body, count = 60) {
  if (reducedMotion()) return;
  const layer = document.createElement('div');
  layer.className = 'confetti';
  const colors = ['#e9f587', '#8ddfaa', '#ffd260', '#ff98c2', '#ae9bff', '#7fd3f7'];
  for (let i = 0; i < count; i++) {
    const s = document.createElement('i');
    s.style.left = `${Math.random() * 100}%`;
    s.style.background = colors[i % colors.length];
    s.style.animationDelay = `${Math.random() * 0.6}s`;
    s.style.animationDuration = `${1.8 + Math.random() * 1.4}s`;
    s.style.transform = `rotate(${Math.random() * 360}deg)`;
    layer.appendChild(s);
  }
  container.appendChild(layer);
  setTimeout(() => layer.remove(), 3600);
}

/** Floating emoji, used for party reactions on the big screen. */
export function floatEmoji(container, emoji, label = '') {
  const el = document.createElement('div');
  el.className = 'float-emoji';
  el.style.left = `${8 + Math.random() * 84}%`;
  el.innerHTML = `<span>${esc(emoji)}</span>${label ? `<small>${esc(label)}</small>` : ''}`;
  container.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

export function loading(text = 'Loading…') {
  return `<div class="center-stage"><div class="mini-planet" aria-hidden="true"></div><p class="muted">${esc(text)}</p></div>`;
}
