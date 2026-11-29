const $ = (sel) => document.querySelector(sel);

let state = { games: [], installDir: null, defaultFolder: '' };
let view = 'store';
const progress = {};            // game id -> 0..1 while installing
const playing = new Set();      // game ids with an open window
const confirming = new Map();   // game id -> timer while "Confirm uninstall" is showing
let chosenFolder = '';
let toastTimer;

// ---------- helpers ----------

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

async function refresh() {
  state = await window.launcher.getState();
  playing.clear();
  state.playing.forEach((id) => playing.add(id));
}

// ---------- first-run setup ----------

function showSetup() {
  $('#app').hidden = true;
  $('#setup').hidden = false;
  chosenFolder = state.defaultFolder;
  renderSetup();
}

function renderSetup() {
  $('#pathText').textContent = chosenFolder;
  $('#recommended').hidden = chosenFolder !== state.defaultFolder;
  $('#setupError').hidden = true;
}

$('#browse').addEventListener('click', async () => {
  const picked = await window.launcher.browseFolder(chosenFolder);
  if (picked) { chosenFolder = picked; renderSetup(); }
});

$('#useFolder').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  const res = await window.launcher.saveFolder(chosenFolder);
  btn.disabled = false;
  if (res.error) {
    $('#setupError').textContent = res.error;
    $('#setupError').hidden = false;
    return;
  }
  await refresh();
  showLauncher();
});

// ---------- launcher ----------

function showLauncher() {
  $('#setup').hidden = true;
  $('#app').hidden = false;
  render();
}

function render() {
  const installed = state.games.filter((g) => g.installed);
  $('#libCount').textContent = installed.length;
  $('#folderPath').textContent = state.installDir;
  $('#folderPath').title = state.installDir;

  document.querySelectorAll('.nav-btn').forEach((b) => {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });

  if (view === 'store') {
    $('#pageTitle').textContent = 'Store';
    $('#pageSub').textContent = installed.length === state.games.length
      ? 'Everything is installed.'
      : 'Pick a game and install it.';
  } else {
    $('#pageTitle').textContent = 'Library';
    $('#pageSub').textContent = installed.length
      ? 'Your installed games.'
      : '';
  }

  const list = view === 'store' ? state.games : installed;
  if (!list.length) {
    $('#grid').innerHTML = `
      <div class="empty">
        <h2>No games installed yet</h2>
        <p>Install a game from the Store and it will show up here.</p>
        <button class="btn btn-yellow" data-action="goto-store" type="button">Browse games</button>
      </div>`;
    return;
  }
  $('#grid').innerHTML = list.map(cardHTML).join('');
}

function cardHTML(g) {
  const installing = g.id in progress;
  const pct = Math.round((progress[g.id] || 0) * 100);
  let main;

  if (installing) {
    main = `<button class="btn btn-progress" style="--p:${pct}%" disabled type="button">Installing ${pct}%</button>`;
  } else if (!g.installed) {
    main = `<button class="btn btn-white" data-action="install" type="button">Install</button>`;
  } else if (playing.has(g.id)) {
    main = `<button class="btn btn-play" data-action="play" type="button">Playing now</button>`;
  } else {
    main = `<button class="btn btn-play" data-action="play" type="button">Play</button>`;
  }

  let extra = '';
  if (view === 'library' && g.installed && !installing) {
    extra = confirming.has(g.id)
      ? `<button class="link-btn danger" data-action="uninstall" type="button">Confirm uninstall</button>`
      : `<button class="link-btn" data-action="uninstall" type="button" title="Your saved progress is kept if you reinstall.">Uninstall</button>`;
  }

  return `
    <article class="card ${g.color}" data-card="${g.id}">
      ${window.ART[g.id] || ''}
      <h2>${g.name}</h2>
      <span class="pill tag">${g.tag}</span>
      <p class="desc">${g.desc}</p>
      <div class="actions">${main}${extra}</div>
    </article>`;
}

// Re-draw one card without touching the rest of the grid.
function updateCard(id) {
  const g = state.games.find((x) => x.id === id);
  const el = document.querySelector(`[data-card="${id}"]`);
  if (!g || !el) return;
  el.outerHTML = cardHTML(g);
}

// ---------- actions ----------

async function install(id) {
  progress[id] = 0;
  updateCard(id);
  const res = await window.launcher.install(id);
  delete progress[id];
  if (res.error) toast(res.error);
  await refresh();
  render();
}

async function uninstall(id) {
  if (!confirming.has(id)) {
    confirming.set(id, setTimeout(() => { confirming.delete(id); updateCard(id); }, 3500));
    updateCard(id);
    return;
  }
  clearTimeout(confirming.get(id));
  confirming.delete(id);
  const res = await window.launcher.uninstall(id);
  if (res.error) toast(res.error);
  await refresh();
  render();
}

async function play(id) {
  const res = await window.launcher.play(id);
  if (res.error) {
    toast(res.error);
    await refresh();
    render();
  }
}

$('#grid').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === 'goto-store') { view = 'store'; render(); return; }
  const id = btn.closest('[data-card]')?.dataset.card;
  if (!id) return;
  if (action === 'install') install(id);
  else if (action === 'uninstall') uninstall(id);
  else if (action === 'play') play(id);
});

document.querySelectorAll('.nav-btn').forEach((b) =>
  b.addEventListener('click', () => { view = b.dataset.view; render(); })
);

$('#openFolder').addEventListener('click', () => window.launcher.openFolder());

$('#changeFolder').addEventListener('click', async () => {
  const picked = await window.launcher.browseFolder(state.installDir);
  if (!picked || picked === state.installDir) return;
  const res = await window.launcher.changeFolder(picked);
  if (res.error) { toast(res.error); return; }
  await refresh();
  render();
  toast(res.moved
    ? `Games folder changed. Moved ${res.moved} installed ${res.moved === 1 ? 'game' : 'games'}.`
    : 'Games folder changed.');
});

window.launcher.onProgress(({ id, pct }) => {
  if (!(id in progress)) return;
  progress[id] = pct;
  updateCard(id);
});

window.launcher.onPlaying(({ id, playing: isPlaying }) => {
  if (isPlaying) playing.add(id); else playing.delete(id);
  updateCard(id);
});

// ---------- start ----------

(async function boot() {
  await refresh();
  if (state.installDir) showLauncher();
  else showSetup();
})();
