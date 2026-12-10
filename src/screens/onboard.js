import { api } from '../lib/api.js';
import { AVATARS, COLORS, levelInfo } from '../lib/data.js';
import { esc, logo, toast } from '../lib/ui.js';
import { sound } from '../lib/sound.js';

/** The explorer form, shared by first-time setup and profile editing. */
export function explorerForm(p = {}, level = 1, submitLabel = 'Start exploring →') {
  const current = p.avatar ?? AVATARS[0].emoji;
  const color = p.color ?? COLORS[0];
  return `<form class="explorer-form">
    <label class="field"><span>Explorer name</span>
      <input name="name" maxlength="16" required autocomplete="nickname" placeholder="e.g. Ava" value="${esc(p.display_name ?? '')}" />
      <small>Shown on the leaderboard. Use a first name or a nickname.</small>
    </label>
    <fieldset><legend>Pick your explorer</legend>
      <div class="avatar-grid">${AVATARS.map((a) => {
        const locked = a.level > level;
        return `<label class="avatar-pick ${locked ? 'locked' : ''}" title="${locked ? `Unlocks at level ${a.level}` : ''}">
          <input type="radio" name="avatar" value="${a.emoji}" ${a.emoji === current ? 'checked' : ''} ${locked ? 'disabled' : ''} />
          <span>${a.emoji}</span>${locked ? `<small>🔒 Lv ${a.level}</small>` : ''}
        </label>`;
      }).join('')}</div>
    </fieldset>
    <fieldset><legend>Your colour</legend>
      <div class="color-row">${COLORS.map((c) => `<label class="swatch" style="--c:${c}">
        <input type="radio" name="color" value="${c}" ${c === color ? 'checked' : ''} aria-label="Colour ${c}" /><span></span></label>`).join('')}</div>
    </fieldset>
    <button class="btn btn-primary btn-xl" type="submit">${esc(submitLabel)}</button>
  </form>`;
}

export function readExplorerForm(form) {
  const data = new FormData(form);
  return {
    display_name: String(data.get('name') ?? '').trim().slice(0, 16),
    avatar: String(data.get('avatar') ?? AVATARS[0].emoji),
    color: String(data.get('color') ?? COLORS[0]),
  };
}

export function mount(root, ctx) {
  root.innerHTML = `<div class="screen onboard">
    <div class="onboard-head">${logo}<p class="eyebrow">WELCOME TO SPARK FINDER ARENA</p>
      <h1>Create your explorer</h1>
      <p class="lead">No sign-up needed. Your progress is saved to this device.</p></div>
    <section class="panel">${explorerForm({}, levelInfo(0).level)}</section>
  </div>`;
  const form = root.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = readExplorerForm(form);
    if (!values.display_name) return toast('Type a name first.', 'warn');
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      ctx.profile = await api.createProfile({ id: ctx.user.id, ...values });
      sound.go();
      ctx.rerender();
    } catch (err) {
      btn.disabled = false;
      toast(err.message.includes('friendlier') ? 'Please choose a friendlier name.' : `Couldn't save: ${err.message}`, 'warn');
    }
  });
}
