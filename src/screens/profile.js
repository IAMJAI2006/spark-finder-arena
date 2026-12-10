import { api } from '../lib/api.js';
import { INDUSTRIES, levelInfo } from '../lib/data.js';
import { topbar, bindTopbar, avatar, esc, toast } from '../lib/ui.js';
import { explorerForm, readExplorerForm } from './onboard.js';

export function mount(root, ctx) {
  const render = () => {
    const p = ctx.profile;
    const lv = levelInfo(p.xp);
    const counts = p.industry_correct ?? {};
    root.innerHTML = `<div class="screen profile">
      ${topbar(ctx, { back: true, title: 'My explorer' })}
      <section class="panel profile-card">
        ${avatar(p, 'xl')}
        <div><h1>${esc(p.display_name)}</h1>
          <p class="muted">Level ${lv.level} explorer · ${p.xp.toLocaleString()} XP</p>
          <div class="xpbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(lv.progress * 100)}"><i style="width:${lv.progress * 100}%"></i></div>
          <p class="tiny muted">${lv.toNext} XP to level ${lv.level + 1}</p></div>
      </section>
      <section class="stats">
        <div><b>${p.best_score.toLocaleString()}</b><span>Best run</span></div>
        <div><b>${p.games_played}</b><span>Spark Runs</span></div>
        <div><b>${p.correct_answers}</b><span>Correct answers</span></div>
        <div><b>${p.party_wins}/${p.party_games}</b><span>Party wins</span></div>
      </section>
      <section class="panel">
        <div class="panel-head"><h2>Industry badges</h2><span class="muted">${p.badges.length} / 7</span></div>
        <p class="muted tiny">Answer 3 questions right in an industry to earn its badge.</p>
        <div class="badges">${Object.entries(INDUSTRIES).map(([id, ind]) => {
          const n = Math.min(3, counts[id] ?? 0);
          const got = p.badges.includes(id);
          return `<div class="badge ${got ? 'got' : ''}" style="--c:${ind.color}">
            <span class="b-icon">${got ? ind.icon : '🔒'}</span><b>${esc(ind.name)}</b><small>${got ? 'Unlocked' : `${n} / 3`}</small></div>`;
        }).join('')}</div>
      </section>
      <section class="panel">
        <div class="panel-head"><h2>Edit explorer</h2></div>
        ${explorerForm(p, lv.level, 'Save changes')}
      </section>
    </div>`;
    bindTopbar(root);
    const form = root.querySelector('form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const values = readExplorerForm(form);
      if (!values.display_name) return toast('Type a name first.', 'warn');
      try {
        ctx.profile = await api.updateProfile(p.id, values);
        toast('Saved!', 'ok');
        render();
      } catch (err) {
        toast(err.message.includes('friendlier') ? 'Please choose a friendlier name.' : `Couldn't save: ${err.message}`, 'warn');
      }
    });
  };
  render();
  ctx.refreshProfile().then(render).catch(() => {});
}
