import './styles.css';
import { supabase, ensureUser } from './lib/supabase.js';
import { api } from './lib/api.js';
import { esc, loading } from './lib/ui.js';
import * as home from './screens/home.js';
import * as onboard from './screens/onboard.js';
import * as solo from './screens/solo.js';
import * as board from './screens/board.js';
import * as profile from './screens/profile.js';
import * as host from './screens/host.js';
import * as player from './screens/player.js';

const app = document.getElementById('app');
let cleanup = null;

const ctx = {
  user: null,
  profile: null,
  async refreshProfile() {
    ctx.profile = (await api.getProfile(ctx.user.id)) ?? ctx.profile;
    return ctx.profile;
  },
  rerender: () => route(),
};

// [pattern, screen, needs an explorer profile first]
const routes = [
  [/^#?\/?$/, home, false],
  [/^#\/solo$/, solo, true],
  [/^#\/board$/, board, false],
  [/^#\/me$/, profile, true],
  [/^#\/host(?:\/([A-Z]{4}))?$/, host, true],
  [/^#\/join(?:\/([A-Za-z]{4}))?$/, player, true],
];

function route() {
  try { cleanup?.(); } catch { /* ignore */ }
  cleanup = null;
  window.scrollTo(0, 0);
  const hash = location.hash || '#/';
  for (const [pattern, screen, needsProfile] of routes) {
    const match = hash.match(pattern);
    if (!match) continue;
    const target = needsProfile && !ctx.profile ? onboard : screen;
    cleanup = target.mount(app, ctx, match.slice(1)) || null;
    return;
  }
  location.replace('#/');
}

async function boot() {
  app.innerHTML = `<div class="screen">${loading('Waking up the career planet…')}</div>`;
  try {
    ctx.user = await ensureUser();
    // A saved session can point at a user that no longer exists. Start fresh if so.
    const { error } = await supabase.auth.getUser();
    if (error) {
      await supabase.auth.signOut().catch(() => {});
      ctx.user = await ensureUser();
    }
    ctx.profile = await api.getProfile(ctx.user.id);
  } catch (err) {
    app.innerHTML = `<div class="screen"><div class="center-stage"><p class="big-emoji">📡</p><h2>Can't reach the planet</h2>
      <p class="muted">${esc(err.message)}</p><button class="btn btn-primary" onclick="location.reload()">Try again</button></div></div>`;
    return;
  }
  window.addEventListener('hashchange', route);
  route();
}

boot();
