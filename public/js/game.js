/* game.js — Suprem Teams client */
(function() {
'use strict';

// ─── STATE ────────────────────────────────────────────────────────────────
const state = {
  screen: 'menu',
  ws: null,
  playerId: null,
  roomId: null,
  isHost: false,
  isPrivate: false,
  mode: 'teams2v2',
  players: {},
  mapData: null,
  blocks: [],
  drops: [],
  projectiles: [],
  throwables: [],
  fires: [],
  explosions: [],
  killFeed: [],
  selectedAbility: 'impel',
  selectedSkin: 0,
  selectedTeam: 'auto',
  selectedMode: 'teams2v2',
  camX: 0,
  camY: 0,
  selfReady: false,
  respawnCountdown: 0,
  scoreTab: false,
  settings: {},
  teamScores: { red: 0, blue: 0 },
};

// Input state
const keys = {};
let prevKeys = {};
let jumpQueued = false;

// Canvas
const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

let animFrame = null;
let lastRender = 0;

// ─── INIT ─────────────────────────────────────────────────────────────────
function init() {
  buildSkinGrid();
  bindMenuEvents();
  bindGameKeys();
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
}

function resizeCanvas() {
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;
}

// ─── SKIN GRID ────────────────────────────────────────────────────────────
function buildSkinGrid() {
  const grid = document.getElementById('skin-grid');
  grid.innerHTML = '';
  C.SKINS.forEach((skin, i) => {
    const div = document.createElement('div');
    div.className = 'skin-swatch' + (i === 0 ? ' selected' : '');
    div.dataset.skin = i;
    const c = document.createElement('canvas');
    c.width = 44; c.height = 44;
    const cx = c.getContext('2d');
    cx.fillStyle = skin.body;
    cx.fillRect(6, 12, 32, 28);
    cx.fillStyle = skin.hat;
    cx.fillRect(6, 4, 32, 10);
    cx.fillStyle = '#000';
    cx.fillRect(16, 10, 4, 4);
    cx.fillRect(24, 10, 4, 4);
    div.appendChild(c);
    div.addEventListener('click', () => {
      document.querySelectorAll('.skin-swatch').forEach(s => s.classList.remove('selected'));
      div.classList.add('selected');
      state.selectedSkin = i;
    });
    grid.appendChild(div);
  });
}

// ─── MENU EVENTS ──────────────────────────────────────────────────────────
function bindMenuEvents() {
  // Ability
  document.querySelectorAll('.ability-card').forEach(el => {
    el.addEventListener('click', () => {
      document.querySelectorAll('.ability-card').forEach(c => c.classList.remove('selected'));
      el.classList.add('selected');
      state.selectedAbility = el.dataset.ability;
    });
  });

  // Mode
  document.querySelectorAll('.mode-btn').forEach(el => {
    el.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('selected'));
      el.classList.add('selected');
      state.selectedMode = el.dataset.mode;
    });
  });

  // Team
  document.querySelectorAll('.team-btn').forEach(el => {
    el.addEventListener('click', () => {
      document.querySelectorAll('.team-btn').forEach(b => b.classList.remove('selected'));
      el.classList.add('selected');
      state.selectedTeam = el.dataset.team === 'auto' ? null : el.dataset.team;
    });
  });

  // Play
  document.getElementById('btn-play').addEventListener('click', () => {
    const name = document.getElementById('input-name').value.trim() || 'Player';
    connect('public', name);
  });

  // Private match flow
  let privateExpanded = false;
  document.getElementById('btn-private').addEventListener('click', () => {
    if (!privateExpanded) {
      privateExpanded = true;
      document.getElementById('join-row').classList.remove('hidden');
      document.getElementById('btn-private').textContent = 'CREATE PRIVATE';
    } else {
      const name = document.getElementById('input-name').value.trim() || 'Player';
      connect('create', name);
    }
  });

  document.getElementById('btn-join').addEventListener('click', () => {
    const roomId = document.getElementById('input-room-id').value.trim().toUpperCase();
    if (!roomId) { toast('Enter a room code', true); return; }
    const name = document.getElementById('input-name').value.trim() || 'Player';
    connect('join', name, roomId);
  });

  // Lobby buttons
  document.getElementById('btn-ready').addEventListener('click', () => {
    state.selfReady = !state.selfReady;
    const btn = document.getElementById('btn-ready');
    btn.classList.toggle('ready-active', state.selfReady);
    btn.textContent = state.selfReady ? 'UNREADY' : 'READY';
    send({ type: 'ready', ready: state.selfReady });
  });

  document.getElementById('btn-back').addEventListener('click', () => {
    if (state.ws) { state.ws.close(); state.ws = null; }
    showScreen('menu');
  });

  // Game over
  document.getElementById('btn-again').addEventListener('click', () => {
    if (state.ws) { state.ws.close(); state.ws = null; }
    showScreen('menu');
    setTimeout(() => {
      const name = document.getElementById('input-name').value.trim() || 'Player';
      connect(state.isPrivate ? 'join' : 'public', name, state.roomId);
    }, 100);
  });
  document.getElementById('btn-menu').addEventListener('click', () => {
    if (state.ws) { state.ws.close(); state.ws = null; }
    showScreen('menu');
  });

  // Room code click → copy
  document.getElementById('lobby-room-id').addEventListener('click', () => {
    navigator.clipboard?.writeText(state.roomId).then(() => toast('Room code copied!'));
  });

  // Host start
  document.getElementById('btn-start-host').addEventListener('click', () => {
    send({ type: 'ready', ready: true });
  });

  // Host settings panel
  document.getElementById('btn-host-settings').addEventListener('click', () => {
    const panel = document.getElementById('lobby-settings');
    if (panel.classList.contains('hidden')) {
      panel.classList.remove('hidden');
      renderSettingsPanel();
    } else {
      panel.classList.add('hidden');
    }
  });
}

// ─── CONNECTION ───────────────────────────────────────────────────────────
function connect(mode, name, roomId) {
  if (state.ws) state.ws.close();
  showOverlay(true);

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}`);
  state.ws = ws;

  ws.onopen = () => {
    showOverlay(false);
    if (mode === 'public') {
      send({ type: 'join_public', mode: state.selectedMode, name, ability: state.selectedAbility, skin: state.selectedSkin, team: state.selectedTeam });
    } else if (mode === 'create') {
      send({ type: 'create_private', mode: state.selectedMode, name, ability: state.selectedAbility, skin: state.selectedSkin, team: state.selectedTeam });
    } else {
      send({ type: 'join_private', roomId, name, ability: state.selectedAbility, skin: state.selectedSkin, team: state.selectedTeam });
    }
  };

  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    handleMessage(msg);
  };

  ws.onclose = () => {
    showOverlay(false);
    if (state.screen === 'game') toast('Disconnected from server', true);
  };

  ws.onerror = () => {
    showOverlay(false);
    toast('Could not connect to server', true);
  };
}

function send(obj) {
  if (state.ws && state.ws.readyState === 1) {
    state.ws.send(JSON.stringify(obj));
  }
}

// ─── MESSAGE HANDLER ──────────────────────────────────────────────────────
function handleMessage(msg) {
  switch (msg.type) {
    case 'joined': {
      state.playerId = msg.playerId;
      state.roomId   = msg.roomId;
      state.isHost   = msg.isHost;
      state.isPrivate = msg.isPrivate;
      state.mode     = msg.mode;
      state.settings = msg.settings || {};
      state.players  = {};
      msg.players.forEach(p => { state.players[p.id] = p; });

      if (msg.started) {
        // Mid-game join not supported; show lobby
      }
      setupLobby();
      showScreen('lobby');
      break;
    }
    case 'room_created': {
      state.roomId = msg.roomId;
      const el = document.getElementById('lobby-room-id');
      el.textContent = msg.roomId;
      el.classList.remove('hidden');
      break;
    }
    case 'player_joined': {
      state.players[msg.player.id] = msg.player;
      renderLobbyPlayers();
      break;
    }
    case 'player_left': {
      delete state.players[msg.id];
      renderLobbyPlayers();
      break;
    }
    case 'ready_change': {
      if (state.players[msg.id]) state.players[msg.id].ready = msg.ready;
      renderLobbyPlayers();
      break;
    }
    case 'game_start': {
      state.mapData = msg.mapData;
      state.blocks  = msg.blocks;
      state.drops   = [];
      state.projectiles = [];
      state.throwables  = [];
      state.fires  = [];
      state.explosions = [];
      state.teamScores = { red: 0, blue: 0 };
      msg.players.forEach(p => { state.players[p.id] = Object.assign(state.players[p.id] || {}, p); });
      document.getElementById('hud-mode-label').textContent = modeLabel(state.mode);
      startGameLoop();
      showScreen('game');
      break;
    }
    case 'snapshot': {
      // Update all players
      msg.players.forEach(sp => {
        const cur = state.players[sp.id] || {};
        // Don't overwrite local prediction for self (basic client-side prediction)
        if (sp.id === state.playerId) {
          Object.assign(cur, sp);
          // Keep local smoothed pos
        } else {
          Object.assign(cur, sp);
        }
        state.players[sp.id] = cur;
      });
      state.drops        = msg.drops || [];
      state.projectiles  = msg.projectiles || [];
      state.throwables   = msg.throwables || [];
      state.fires        = msg.fires || [];
      break;
    }
    case 'kill': {
      addKillFeedEntry(msg);
      if (msg.teamScores) state.teamScores = msg.teamScores;
      updateTeamHUD();
      break;
    }
    case 'player_died': {
      const p = state.players[msg.id];
      if (p) { p.alive = false; p.lives = msg.lives; }
      if (msg.id === state.playerId) {
        state.respawnCountdown = msg.respawnIn;
        updateRespawnBanner();
      }
      break;
    }
    case 'player_eliminated': {
      const p = state.players[msg.id];
      if (p) { p.alive = false; p.isGhost = true; }
      if (msg.id === state.playerId) {
        document.getElementById('ghost-banner').classList.remove('hidden');
        document.getElementById('respawn-banner').classList.add('hidden');
      }
      break;
    }
    case 'respawn': {
      const p = state.players[msg.id];
      if (p) { p.x = msg.x; p.y = msg.y; p.alive = true; p.isGhost = false; p.lives = msg.lives; p.health = 100; }
      if (msg.id === state.playerId) {
        document.getElementById('respawn-banner').classList.add('hidden');
        document.getElementById('ghost-banner').classList.add('hidden');
        state.respawnCountdown = 0;
      }
      break;
    }
    case 'pickup': {
      const p = state.players[state.playerId];
      if (p) { p.weapon = msg.weapon; p.ammo = msg.ammo; }
      break;
    }
    case 'damage': {
      const p = state.players[msg.id];
      if (p) p.health = msg.hp;
      break;
    }
    case 'attack_anim': {
      const p = state.players[msg.id];
      if (p) { p.attackAnim = 0.15; if (msg.ammo !== undefined) p.ammo = msg.ammo; }
      break;
    }
    case 'ability_used': {
      const p = state.players[msg.id];
      if (p) p.abilityActiveAnim = 0.3;
      break;
    }
    case 'explode': {
      state.explosions.push({ x: msg.x, y: msg.y, aoe: msg.aoe, life: 0.5, maxLife: 0.5 });
      break;
    }
    case 'drop_created': {
      state.drops.push(msg.drop);
      break;
    }
    case 'drop_taken': {
      state.drops = state.drops.filter(d => d.id !== msg.dropId);
      break;
    }
    case 'block_broken': {
      state.blocks = state.blocks.filter(b =>
        !(Math.floor(b.x/40) === msg.bx && Math.floor(b.y/40) === msg.by)
      );
      break;
    }
    case 'game_over': {
      stopGameLoop();
      showGameOver(msg);
      break;
    }
    case 'lobby': {
      msg.players.forEach(p => { state.players[p.id] = Object.assign(state.players[p.id] || {}, p); });
      state.selfReady = false;
      const btn = document.getElementById('btn-ready');
      btn.classList.remove('ready-active');
      btn.textContent = 'READY';
      setupLobby();
      showScreen('lobby');
      break;
    }
    case 'settings_updated': {
      state.settings = msg.settings;
      break;
    }
    case 'countdown': {
      const el = document.getElementById('respawn-banner');
      if (msg.count > 0) {
        el.classList.remove('hidden');
        el.textContent = 'STARTING IN ' + msg.count + '...';
        el.style.fontSize = '48px';
      } else {
        el.classList.add('hidden');
      }
      break;
    }
    case 'chat': {
      toast(`${esc(msg.from)}: ${esc(msg.msg)}`);
      break;
    }
    case 'kicked': {
      toast('You were kicked from the room', true);
      showScreen('menu');
      break;
    }
    case 'host_transfer': {
      state.isHost = true;
      document.getElementById('btn-start-host').classList.remove('hidden');
      document.getElementById('btn-host-settings').classList.remove('hidden');
      toast('You are now the host');
      break;
    }
  }
}

// ─── LOBBY ────────────────────────────────────────────────────────────────
function setupLobby() {
  if (state.roomId && state.isPrivate) {
    const el = document.getElementById('lobby-room-id');
    el.textContent = state.roomId;
    el.classList.remove('hidden');
  }
  if (state.isHost && state.isPrivate) {
    document.getElementById('btn-start-host').classList.remove('hidden');
    document.getElementById('btn-host-settings').classList.remove('hidden');
  }
  renderLobbyPlayers();
}

function renderLobbyPlayers() {
  const cont = document.getElementById('lobby-players');
  cont.innerHTML = '';
  Object.values(state.players).forEach(p => {
    const div = document.createElement('div');
    div.className = 'lobby-player' + (p.ready ? ' ready' : '');

    const teamColor = p.team ? (C.TEAM_COLORS[p.team] || '#aaa') : '#aaa';
    const skin = C.SKINS[p.skin] || C.SKINS[0];

    // Mini canvas
    const c = document.createElement('canvas');
    c.width = 36; c.height = 36; c.className = 'lp-skin-preview';
    const cx = c.getContext('2d');
    cx.fillStyle = skin.body;
    cx.fillRect(5, 10, 26, 22);
    cx.fillStyle = teamColor;
    cx.fillRect(5, 14, 26, 6);
    cx.fillStyle = skin.hat;
    cx.fillRect(5, 4, 26, 8);
    cx.fillStyle = '#000';
    cx.fillRect(12, 8, 3, 3);
    cx.fillRect(21, 8, 3, 3);

    div.innerHTML = `
      <div class="lp-team-dot" style="background:${teamColor}"></div>
    `;
    div.appendChild(c);
    div.innerHTML += `
      <div class="lp-info">
        <div class="lp-name">${esc(p.name)}${p.id === state.playerId ? ' <span style="color:var(--accent);font-size:10px">YOU</span>' : ''}</div>
        <div class="lp-details">${abilityName(p.ability)} · ${teamLabel(p.team)}</div>
      </div>
      <div class="lp-ready ${p.ready ? 'yes' : 'no'}">${p.ready ? '✓ READY' : 'NOT READY'}</div>
    `;
    cont.appendChild(div);
  });
}

// ─── SETTINGS PANEL ──────────────────────────────────────────────────────
function renderSettingsPanel() {
  const panel = document.getElementById('lobby-settings');
  const s = state.settings;
  panel.innerHTML = `
    <div style="padding:12px;background:var(--bg3);border:1px solid var(--border);border-radius:8px;display:flex;flex-direction:column;gap:10px;">
      <div style="font-size:11px;letter-spacing:3px;color:var(--muted);font-weight:700;">HOST SETTINGS</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:13px;">
        <label>Lives: <input id="s-lives" type="number" min="1" max="10" value="${s.lives||5}" style="width:50px;background:var(--bg);border:1px solid var(--border);color:var(--text);border-radius:4px;padding:2px 6px;"></label>
        <label>Damage: <select id="s-dmg" style="background:var(--bg);border:1px solid var(--border);color:var(--text);border-radius:4px;padding:2px;">
          <option value="0.5" ${s.damageMult==0.5?'selected':''}>×0.5</option>
          <option value="1" ${(!s.damageMult||s.damageMult==1)?'selected':''}>×1 (normal)</option>
          <option value="1.5" ${s.damageMult==1.5?'selected':''}>×1.5</option>
          <option value="2" ${s.damageMult==2?'selected':''}>×2</option>
        </select></label>
        <label>Speed: <select id="s-spd" style="background:var(--bg);border:1px solid var(--border);color:var(--text);border-radius:4px;padding:2px;">
          <option value="0.75" ${s.speedMult==0.75?'selected':''}>×0.75</option>
          <option value="1" ${(!s.speedMult||s.speedMult==1)?'selected':''}>×1</option>
          <option value="1.5" ${s.speedMult==1.5?'selected':''}>×1.5</option>
        </select></label>
        <label>Knockback: <select id="s-kb" style="background:var(--bg);border:1px solid var(--border);color:var(--text);border-radius:4px;padding:2px;">
          <option value="0.5" ${s.knockbackMult==0.5?'selected':''}>×0.5</option>
          <option value="1" ${(!s.knockbackMult||s.knockbackMult==1)?'selected':''}>×1</option>
          <option value="2" ${s.knockbackMult==2?'selected':''}>×2</option>
          <option value="3" ${s.knockbackMult==3?'selected':''}>×3 Chaos</option>
        </select></label>
        <label>Map: <select id="s-map" style="background:var(--bg);border:1px solid var(--border);color:var(--text);border-radius:4px;padding:2px;">
          <option value="">Random</option>
          ${Object.keys(C.MAPS).map(k => `<option value="${k}" ${s.map===k?'selected':''}>${C.MAPS[k].name}</option>`).join('')}
        </select></label>
      </div>
      <button id="s-apply" style="padding:6px 16px;background:var(--accent);border:none;border-radius:6px;color:#fff;font-family:var(--font);font-weight:700;font-size:13px;letter-spacing:2px;cursor:pointer;">APPLY</button>
    </div>
  `;
  document.getElementById('s-apply').addEventListener('click', () => {
    send({ type: 'settings', settings: {
      lives:        parseInt(document.getElementById('s-lives').value) || 5,
      damageMult:   parseFloat(document.getElementById('s-dmg').value) || 1,
      speedMult:    parseFloat(document.getElementById('s-spd').value) || 1,
      knockbackMult:parseFloat(document.getElementById('s-kb').value) || 1,
      map:          document.getElementById('s-map').value || null,
    }});
    toast('Settings applied');
  });
}

function startGameLoop() {
  if (animFrame) cancelAnimationFrame(animFrame);

  // Send inputs at 30hz
  inputInterval = setInterval(sendInput, 33);

  function loop(ts) {
    const dt = Math.min((ts - lastRender) / 1000, 0.05);
    lastRender = ts;

    // Countdown respawn
    if (state.respawnCountdown > 0) {
      state.respawnCountdown -= dt;
      if (state.respawnCountdown < 0) state.respawnCountdown = 0;
      updateRespawnBanner();
    }

    // Fade explosions
    state.explosions = state.explosions.filter(e => {
      e.life -= dt;
      return e.life > 0;
    });

    render(ts);
    updateHUD();
    animFrame = requestAnimationFrame(loop);
  }
  animFrame = requestAnimationFrame(loop);
}

function stopGameLoop() {
  if (animFrame) cancelAnimationFrame(animFrame);
  if (inputInterval) clearInterval(inputInterval);
  animFrame = null;
}

// ─── INPUT ────────────────────────────────────────────────────────────────
function bindGameKeys() {
  document.addEventListener('keydown', e => {
    // Prevent browser shortcuts during game
    if (state.screen === 'game') {
      if (['Space','Tab','ShiftLeft','ShiftRight','KeyW','KeyA','KeyD','KeyF','KeyS'].includes(e.code)) {
        e.preventDefault();
      }
    }
    if (!keys[e.code]) {
      keys[e.code] = true;
      if ((e.code === 'KeyW' || e.code === 'Space') && state.screen === 'game') {
        // Only jump on keydown
      }
    }
    if (e.code === 'Tab' && state.screen === 'game') {
      document.getElementById('scoreboard').classList.toggle('hidden');
      rebuildScoreboard();
    }
  });

  document.addEventListener('keyup', e => {
    keys[e.code] = false;
    if (e.code === 'Tab') document.getElementById('scoreboard').classList.add('hidden');
  });
}

function sendInput() {
  if (state.screen !== 'game') return;
  const self = state.players[state.playerId];
  const jumpPress = (keys['KeyW'] || keys['Space'] || keys['ArrowUp']) && !(prevKeys['KeyW'] || prevKeys['Space'] || prevKeys['ArrowUp']);

  const msg = {
    type: 'input',
    left:    !!(keys['KeyA'] || keys['ArrowLeft']),
    right:   !!(keys['KeyD'] || keys['ArrowRight']),
    jump:    !!(keys['KeyW'] || keys['Space'] || keys['ArrowUp']),
    jumpPress,
    attack:  !!(keys['Space'] || keys['KeyZ'] || keys['Enter']),
    ability: !!(keys['ShiftLeft'] || keys['ShiftRight']),
    pickup:  !!keys['KeyF'],
    drop:    !!(keys['KeyF'] && keys['ShiftLeft']),
    down:    !!(keys['KeyS'] || keys['ArrowDown']),
    seq:     seqCounter++,
  };

  // Remap: Space is attack, W is jump
  msg.attack = !!(keys['Space']);
  msg.jump   = !!(keys['KeyW'] || keys['ArrowUp']);

  send(msg);
  Object.assign(prevKeys, keys);
  prevKeys = { ...keys };
}

// ─── RENDER ───────────────────────────────────────────────────────────────
function render(ts) {
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  if (!state.mapData) { ctx.fillStyle = '#0e0e18'; ctx.fillRect(0,0,W,H); return; }

  const self = state.players[state.playerId];
  // Camera: follow self, or free for ghost
  let targetCX, targetCY;
  if (self) {
    targetCX = self.x + C.PLAYER_W/2 - W/2;
    targetCY = self.y + C.PLAYER_H/2 - H/2;
  } else {
    // Follow first alive player
    const alive = Object.values(state.players).find(p => p.alive && !p.isGhost);
    if (alive) { targetCX = alive.x - W/2; targetCY = alive.y - H/2; }
    else { targetCX = state.camX; targetCY = state.camY; }
  }

  // Clamp camera to map
  const mapW = (state.mapData.width || 50) * C.BLOCK;
  const mapH = (state.mapData.height || 20) * C.BLOCK;
  targetCX = Math.max(0, Math.min(mapW - W, targetCX));
  targetCY = Math.max(0, Math.min(mapH - H, targetCY));

  // Smooth camera
  state.camX += (targetCX - state.camX) * 0.14;
  state.camY += (targetCY - state.camY) * 0.14;

  const camX = state.camX, camY = state.camY;

  // Background
  Renderer.drawBackground(ctx, state.mapData, camX, camY, W, H);

  // Blocks
  state.blocks.forEach(b => Renderer.drawBlock(ctx, b, camX, camY));

  // Fires
  state.fires.forEach(f => Renderer.drawFire(ctx, f, camX, camY, ts));

  // Drops (weapon pickups)
  state.drops.forEach(d => Renderer.drawDrop(ctx, d, camX, camY, ts));

  // Throwables
  state.throwables.forEach(t => Renderer.drawThrowable(ctx, t, camX, camY));

  // Projectiles
  state.projectiles.forEach(p => Renderer.drawProjectile(ctx, p, camX, camY));

  // Explosions
  state.explosions.forEach(e => Renderer.drawExplosion(ctx, e, camX, camY));

  // Players — draw ghosts first (underneath), then alive
  const players = Object.values(state.players);
  players.filter(p => p.isGhost).forEach(p => Renderer.drawPlayer(ctx, p, state.playerId, camX, camY));
  players.filter(p => !p.isGhost).forEach(p => Renderer.drawPlayer(ctx, p, state.playerId, camX, camY));
}

// ─── HUD UPDATE ───────────────────────────────────────────────────────────
function updateHUD() {
  const self = state.players[state.playerId];
  if (!self) return;

  // Health bar
  const hp = Math.max(0, self.health || 0);
  const hpFill = document.getElementById('hud-hp-fill');
  hpFill.style.width = hp + '%';
  hpFill.style.background = hp > 50 ? '#44dd66' : hp > 25 ? '#ffcc22' : '#ff3344';

  // Lives (hearts)
  const livesEl = document.getElementById('hud-lives');
  livesEl.innerHTML = '';
  const total = state.settings.lives || C.DEFAULT_LIVES;
  for (let i = 0; i < total; i++) {
    const heart = document.createElement('span');
    heart.className = 'life-heart' + (i >= (self.lives || 0) ? ' dead' : '');
    heart.style.color = i < (self.lives || 0) ? '#e84057' : '#333';
    heart.textContent = '♥';
    livesEl.appendChild(heart);
  }

  // Weapon
  const wd = self.weapon ? C.WEAPONS[self.weapon] : null;
  document.getElementById('hud-weapon').textContent = wd ? wd.name : 'FISTS';
  document.getElementById('hud-weapon').style.color = wd ? (wd.color || '#fff') : '#666';
  document.getElementById('hud-ammo').textContent = wd && wd.ammo ? (self.ammo || 0) : '';

  // Ability
  const ab = document.getElementById('hud-ability');
  const abInfo = C.ABILITIES[self.ability];
  const cd = self.abilityCooldown || 0;
  if (cd > 0) {
    ab.textContent = (abInfo ? abInfo.name : self.ability) + ' ' + cd.toFixed(1) + 's';
    ab.style.color = 'rgba(255,255,255,0.4)';
  } else {
    ab.textContent = (abInfo ? abInfo.name : self.ability) + ' READY';
    ab.style.color = '#c77dff';
  }

  // Team HUD
  updateTeamHUD();
}

function updateTeamHUD() {
  const isTeam = state.mode && state.mode.startsWith('teams');
  document.getElementById('hud-red').style.display = isTeam ? '' : 'none';
  document.getElementById('hud-blue').style.display = isTeam ? '' : 'none';

  if (isTeam) {
    renderTeamLives('red',  'red-lives');
    renderTeamLives('blue', 'blue-lives');
  }
}

function renderTeamLives(team, elId) {
  const el = document.getElementById(elId);
  el.innerHTML = '';
  const total = state.settings.lives || C.DEFAULT_LIVES;
  Object.values(state.players).filter(p => p.team === team).forEach(p => {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:3px;margin-bottom:3px;';
    const name = document.createElement('span');
    name.style.cssText = `font-size:10px;font-weight:700;color:${C.TEAM_COLORS[team]};letter-spacing:1px;min-width:60px;`;
    name.textContent = p.name.substring(0,7);
    row.appendChild(name);
    for (let i = 0; i < total; i++) {
      const h = document.createElement('span');
      h.className = 'life-heart' + (i >= (p.lives || 0) ? ' dead' : '');
      h.style.color = i < (p.lives || 0) ? C.TEAM_COLORS[team] : '#333';
      h.textContent = '♥';
      row.appendChild(h);
    }
    el.appendChild(row);
  });
}

// ─── KILL FEED ────────────────────────────────────────────────────────────
function addKillFeedEntry(msg) {
  const feed = document.getElementById('kill-feed');
  const el = document.createElement('div');
  el.className = 'kill-entry';

  const kColor = msg.killerTeam ? (C.TEAM_COLORS[msg.killerTeam] || '#fff') : '#aaa';
  const vColor = msg.victimTeam ? (C.TEAM_COLORS[msg.victimTeam] || '#fff') : '#aaa';

  el.innerHTML = msg.killer
    ? `<span style="color:${kColor}">${esc(msg.killer)}</span> <span style="color:#666">✕</span> <span style="color:${vColor}">${esc(msg.victim)}</span>`
    : `<span style="color:${vColor}">${esc(msg.victim)}</span> <span style="color:#666">fell</span>`;

  feed.appendChild(el);
  setTimeout(() => { if (feed.contains(el)) feed.removeChild(el); }, 3500);
  if (feed.children.length > 5) feed.removeChild(feed.children[0]);
}

// ─── RESPAWN BANNER ────────────────────────────────────────────────────────
function updateRespawnBanner() {
  const el = document.getElementById('respawn-banner');
  if (state.respawnCountdown > 0) {
    el.classList.remove('hidden');
    el.textContent = 'RESPAWNING IN ' + Math.ceil(state.respawnCountdown);
  } else {
    el.classList.add('hidden');
  }
}

// ─── SCOREBOARD ───────────────────────────────────────────────────────────
function rebuildScoreboard() {
  const tbl = document.getElementById('sb-table');
  const rows = Object.values(state.players).sort((a, b) => (b.kills || 0) - (a.kills || 0));
  tbl.innerHTML = `
    <tr>
      <th>PLAYER</th><th>TEAM</th><th>K</th><th>D</th><th>LIVES</th>
    </tr>
    ${rows.map(p => {
      const tc = p.team ? (C.TEAM_COLORS[p.team] || '#aaa') : '#aaa';
      return `<tr style="${p.id === state.playerId ? 'color:#c77dff' : ''}">
        <td>${esc(p.name)}</td>
        <td style="color:${tc}">${p.team ? p.team.toUpperCase() : '-'}</td>
        <td>${p.kills || 0}</td>
        <td>${p.deaths || 0}</td>
        <td>${p.lives !== undefined ? p.lives : '?'}</td>
      </tr>`;
    }).join('')}
  `;
}

// ─── GAME OVER ────────────────────────────────────────────────────────────
function showGameOver(msg) {
  stopGameLoop();
  const isTeam = state.mode && state.mode.startsWith('teams');
  const titleEl = document.getElementById('gameover-title');
  const subtitleEl = document.getElementById('gameover-subtitle');

  if (isTeam) {
    const wColor = msg.winner ? (C.TEAM_COLORS[msg.winner] || '#fff') : '#fff';
    titleEl.textContent = msg.winner ? 'TEAM ' + msg.winner.toUpperCase() + ' WINS' : 'DRAW';
    titleEl.style.color = wColor;
    subtitleEl.textContent = msg.winner ? 'Victory!' : '';
  } else {
    const winner = msg.scores && msg.scores[0];
    titleEl.textContent = winner ? winner.name + ' WINS' : 'DRAW';
    titleEl.style.color = '#c77dff';
    subtitleEl.textContent = '';
  }

  const scoresEl = document.getElementById('gameover-scores');
  const rows = (msg.scores || []).map((p, i) => {
    const tc = p.team ? (C.TEAM_COLORS[p.team] || '#aaa') : '#aaa';
    return `<tr>
      <td style="color:${tc};font-size:16px">${i === 0 ? '🏆 ' : ''}${esc(p.name)}</td>
      <td style="color:${tc}">${p.team ? p.team.toUpperCase() : '-'}</td>
      <td>${p.kills}</td>
      <td>${p.deaths}</td>
    </tr>`;
  }).join('');

  scoresEl.innerHTML = `
    <tr><th>PLAYER</th><th>TEAM</th><th>KILLS</th><th>DEATHS</th></tr>
    ${rows}
  `;

  showScreen('gameover');
}

// ─── HELPERS ─────────────────────────────────────────────────────────────
function showScreen(name) {
  state.screen = name;
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
  const el = document.getElementById('screen-' + name);
  if (el) { el.classList.remove('hidden'); el.classList.add('active'); }
  if (name !== 'game') stopGameLoop();
  if (name !== 'game') {
    document.getElementById('ghost-banner').classList.add('hidden');
    document.getElementById('respawn-banner').classList.add('hidden');
  }
}

function showOverlay(show) {
  document.getElementById('overlay-connecting').classList.toggle('hidden', !show);
}

function toast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden', 'error');
  if (isError) el.classList.add('error');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 3000);
}

function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function abilityName(ab) {
  return C.ABILITIES[ab]?.name || ab || '?';
}

function teamLabel(team) {
  if (!team) return 'FFA';
  return team.toUpperCase();
}

function modeLabel(mode) {
  const map = { ffa: 'FREE FOR ALL', teams2v2: '2 v 2 TEAMS', teams3v3: '3 v 3 TEAMS', teams4v4: '4 v 4 TEAMS' };
  return map[mode] || mode;
}

// ─── BOOT ────────────────────────────────────────────────────────────────
init();

})();
