const C = require('../public/js/constants');

const TICK_MS = 1000 / C.TICK_RATE;
const MIN_PLAYERS_TO_START = 1; // Allow solo play for testing

class GameRoom {
  constructor(id, mode, isPrivate) {
    this.id = id;
    this.mode = mode; // 'ffa', 'teams2v2', 'teams3v3', 'teams4v4'
    this.isPrivate = isPrivate;
    this.started = false;
    this.players = new Map(); // id -> PlayerState
    this.hostId = null;
    this.tickInterval = null;
    this.weaponDrops = []; // { id, weaponKey, x, y, vy }
    this.projectiles = []; // { id, ... }
    this.throwables = []; // grenades/molotovs in flight
    this.fires = []; // molotov fire zones
    this.nextProjId = 0;
    this.map = null;
    this.mapBlocks = []; // { x, y, w, h, type, right, bottom } in pixels
    this.dropIdCounter = 0;
    this.lastWeaponSpawn = 0;
    this.countdownTimer = 0;  // pre-game countdown
    this.countdownInterval = null;
    this.settings = {
      lives: C.DEFAULT_LIVES,
      damageMult: 1,
      jumpMult: 1,
      speedMult: 1,
      knockbackMult: 1,
      weaponSet: [],
    };
    this.teamScores = { red: 0, blue: 0 };
    this.lastUpdateTime = Date.now();
  }

  // ─── PLAYER MANAGEMENT ──────────────────────────────────────────────────
  addPlayer(ws, name, ability, weapons, skin, teamPref) {
    if (this.players.size === 0) this.hostId = ws.id;

    const team = this._assignTeam(teamPref);
    const spawn = this._getSpawnPoint(team);

    const player = {
      id: ws.id,
      ws,
      name: name.substring(0, 16).replace(/[<>]/g, ''),
      ability,
      weapons: weapons.length ? weapons : Object.keys(C.WEAPONS),
      skin: Math.min(skin, C.SKINS.length - 1),
      team,
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      lives: this.settings.lives,
      health: 100,
      maxHealth: 100,
      onGround: false,
      jumpsLeft: 2,
      facing: 1,
      heldWeapon: null,
      ammo: 0,
      attackCooldown: 0,
      abilityCooldown: 0,
      abilityActive: false,
      abilityTimer: 0,
      isGhost: false,
      ghostCooldown: 0,
      alive: true,
      ready: false,
      inputs: {},
      attackPressed: false,
      seq: 0,
      lastSeq: 0,
      kills: 0,
      deaths: 0,
      respawnTimer: 0,
      hitFlash: 0,
      invincible: 0,
    };

    // Define pixel-rect helpers immediately (not redefined each tick)
    Object.defineProperties(player, {
      right:  { get() { return this.x + C.PLAYER_W; }, configurable: true },
      bottom: { get() { return this.y + C.PLAYER_H; }, configurable: true },
    });

    ws.playerName = name;
    this.players.set(ws.id, player);

    // Send current state to new player
    ws.send(JSON.stringify({
      type: 'joined',
      playerId: ws.id,
      roomId: this.id,
      isHost: this.hostId === ws.id,
      isPrivate: this.isPrivate,
      mode: this.mode,
      settings: this.settings,
      players: this._serializeAllPlayers(),
      started: this.started,
    }));

    // Notify others
    this.broadcast({
      type: 'player_joined',
      player: this._serializePlayer(player),
    }, ws.id);

    if (!this.isPrivate) this._checkAutoStart();
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    this.broadcast({ type: 'player_left', id });
    if (this.started) this._checkEndCondition();
    // Transfer host
    if (this.hostId === id && this.players.size > 0) {
      this.hostId = this.players.keys().next().value;
      const newHost = this.players.get(this.hostId);
      if (newHost) newHost.ws.send(JSON.stringify({ type: 'host_transfer' }));
    }
  }

  kickPlayer(targetId) {
    const p = this.players.get(targetId);
    if (!p) return;
    p.ws.send(JSON.stringify({ type: 'kicked' }));
    p.ws.close();
  }

  applySettings(s) {
    if (s.lives) this.settings.lives = Math.min(10, Math.max(1, s.lives));
    if (s.damageMult) this.settings.damageMult = Math.min(3, Math.max(0.5, s.damageMult));
    if (s.jumpMult) this.settings.jumpMult = Math.min(2, Math.max(0.5, s.jumpMult));
    if (s.speedMult) this.settings.speedMult = Math.min(2, Math.max(0.5, s.speedMult));
    if (s.knockbackMult) this.settings.knockbackMult = Math.min(3, Math.max(0.5, s.knockbackMult));
    if (s.weaponSet) this.settings.weaponSet = s.weaponSet;
    if (s.map) this.settings.map = s.map;
    this.broadcast({ type: 'settings_updated', settings: this.settings });
  }

  setReady(id, ready) {
    const p = this.players.get(id);
    if (!p) return;
    p.ready = ready;
    this.broadcast({ type: 'ready_change', id, ready });
    // Start when all ready (1+ for private host, 2+ for public)
    const minPlayers = this.isPrivate ? 1 : 2;
    if (!this.started && this._allReady() && this.players.size >= minPlayers) {
      this._startCountdown();
    }
  }

  // ─── GAME LOOP ───────────────────────────────────────────────────────────
  _startCountdown() {
    if (this.countdownInterval) return;
    this.countdownTimer = 3;
    this.broadcast({ type: 'countdown', count: this.countdownTimer });
    this.countdownInterval = setInterval(() => {
      this.countdownTimer--;
      if (this.countdownTimer <= 0) {
        clearInterval(this.countdownInterval);
        this.countdownInterval = null;
        this._startGame();
      } else {
        this.broadcast({ type: 'countdown', count: this.countdownTimer });
      }
    }, 1000);
  }

  _startGame() {
    this.started = true;
    const mapKey = this.settings.map || this._pickMap();
    this.map = C.MAPS[mapKey] || C.MAPS.battlefun;
    this._buildMapBlocks();
    this._resetAllPlayers();
    this.lastWeaponSpawn = Date.now();
    this.teamScores = { red: 0, blue: 0 };

    this.broadcast({
      type: 'game_start',
      map: mapKey,
      mapData: this.map,
      blocks: this.mapBlocks,
      players: this._serializeAllPlayers(),
    });

    this.lastUpdateTime = Date.now();
    this.tickInterval = setInterval(() => this._tick(), TICK_MS);
  }

  stop() {
    if (this.tickInterval) { clearInterval(this.tickInterval); this.tickInterval = null; }
    if (this.countdownInterval) { clearInterval(this.countdownInterval); this.countdownInterval = null; }
  }

  _tick() {
    const now = Date.now();
    const dt = Math.min((now - this.lastUpdateTime) / 1000, 0.05);
    this.lastUpdateTime = now;

    // Spawn weapon drops periodically
    if (now - this.lastWeaponSpawn > C.WEAPON_SPAWN_INTERVAL) {
      this._spawnWeaponDrop();
      this.lastWeaponSpawn = now;
    }

    // Update weapon drop physics (they fall from sky)
    for (const d of this.weaponDrops) {
      if (d.vy !== undefined) {
        d.vy += 1200 * dt;
        d.y  += d.vy * dt;
        // Land on blocks
        for (const b of this.mapBlocks) {
          if (d.x >= b.x && d.x <= b.right && d.y >= b.y - 6 && d.y <= b.y + 8 && d.vy > 0) {
            d.y  = b.y;
            d.vy = 0;
            break;
          }
        }
        // Clamp to ground
        const groundY = this.map.height * C.BLOCK;
        if (d.y > groundY) { d.y = groundY; d.vy = 0; }
      }
    }

    // Update each player
    for (const [, p] of this.players) {
      if (!p.alive) {
        if (!p.isGhost && p.respawnTimer > 0) {
          p.respawnTimer -= dt;
          if (p.respawnTimer <= 0) this._respawn(p);
        }
        if (p.isGhost) this._updateGhost(p, dt);
        continue;
      }
      this._updatePlayer(p, dt);
    }

    // Update projectiles
    this._updateProjectiles(dt);

    // Update throwables
    this._updateThrowables(dt);

    // Update fires
    this._updateFires(dt);

    // Send state snapshot
    this._sendSnapshot();
  }

  _updatePlayer(p, dt) {
    const inp = p.inputs;
    const spd = C.MOVE_SPEED * this.settings.speedMult * (p.heldWeapon ? (C.WEAPONS[p.heldWeapon]?.speedMult || 1) : 1);

    // Timers
    if (p.attackCooldown > 0) p.attackCooldown -= dt;
    if (p.abilityCooldown > 0) p.abilityCooldown -= dt;
    if (p.abilityTimer > 0) { p.abilityTimer -= dt; if (p.abilityTimer <= 0) p.abilityActive = false; }
    if (p.invincible > 0) p.invincible -= dt;

    // Horizontal
    if (inp.left)  { p.vx -= (spd + p.vx) * (p.onGround ? 0.45 : 0.22); p.facing = -1; }
    if (inp.right) { p.vx += (spd - p.vx) * (p.onGround ? 0.45 : 0.22); p.facing = 1;  }

    // Friction
    if (p.onGround) {
      if (!inp.left && !inp.right) p.vx *= C.FRICTION_GROUND;
    } else {
      p.vx *= C.FRICTION_AIR;
    }

    // Gravity
    p.vy += C.GRAVITY * this.settings.jumpMult * dt;

    // Clamp fall speed
    if (p.vy > 1800) p.vy = 1800;

    // Integrate
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    // Collision
    p.onGround = false;
    this._resolveBlocks(p);

    // Pickup weapon drops — auto-pickup if unarmed, F to swap if armed
    for (let i = this.weaponDrops.length - 1; i >= 0; i--) {
      const d = this.weaponDrops[i];
      const dx = p.x + C.PLAYER_W / 2 - d.x;
      const dy = (p.y + C.PLAYER_H) - d.y;
      if (Math.abs(dx) < 30 && Math.abs(dy) < 32) {
        const wantsPickup = !p.heldWeapon || (inp.pickup && !inp._prevPickup);
        if (wantsPickup) {
          this._giveWeapon(p, d);
          this.weaponDrops.splice(i, 1);
          this.broadcast({ type: 'drop_taken', dropId: d.id, playerId: p.id });
        }
      }
    }
    inp._prevPickup = inp.pickup;

    // Attack
    if (inp.attack && !inp._prevAttack && p.attackCooldown <= 0 && p.heldWeapon) {
      this._doAttack(p);
    } else if (inp.attack && p.heldWeapon) {
      const wd = C.WEAPONS[p.heldWeapon];
      // Auto-fire for SMG
      if (wd && wd.category === 'gun' && p.attackCooldown <= 0 && wd.name === 'SMG') {
        this._doAttack(p);
      }
    }
    inp._prevAttack = inp.attack;

    // Ability
    if (inp.ability && !inp._prevAbility && p.abilityCooldown <= 0) {
      this._useAbility(p);
    }
    inp._prevAbility = inp.ability;

    // Drop weapon
    if (inp.drop && !inp._prevDrop && p.heldWeapon) {
      this._dropWeapon(p);
    }
    inp._prevDrop = inp.drop;

    // Fell off map
    if (p.y > (this.map.height + 5) * C.BLOCK) {
      this._killPlayer(p, null);
    }
  }

  _updateGhost(p, dt) {
    const inp = p.inputs;
    const spd = 360;
    if (inp.left)  p.x -= spd * dt;
    if (inp.right) p.x += spd * dt;
    if (inp.jump)  p.y -= spd * dt;
    if (inp.down)  p.y += spd * dt;
  }

  _resolveBlocks(p) {
    const pw = C.PLAYER_W, ph = C.PLAYER_H;
    for (const b of this.mapBlocks) {
      // Quick AABB check using pre-computed right/bottom
      if (p.right <= b.x || p.x >= b.right || p.bottom <= b.y || p.y >= b.bottom) continue;

      const overlapX = Math.min(p.right - b.x, b.right - p.x);
      const overlapY = Math.min(p.bottom - b.y, b.bottom - p.y);

      if (b.type === 'platform') {
        // Only collide from above while falling, using previous bottom position
        const prevBottom = p.y + ph - p.vy * (TICK_MS / 1000);
        if (p.vy >= 0 && prevBottom <= b.y + 6) {
          p.y = b.y - ph;
          p.vy = 0;
          p.onGround = true;
          p.jumpsLeft = 2;
        }
      } else {
        // Solid block - push out on shortest axis
        if (overlapX < overlapY) {
          if (p.x + pw / 2 < b.x + b.w / 2) { p.x = b.x - pw; }
          else                                { p.x = b.right; }
          p.vx = 0;
        } else {
          if (p.y + ph / 2 < b.y + b.h / 2) {
            p.y = b.y - ph;
            p.vy = 0;
            p.onGround = true;
            p.jumpsLeft = 2;
          } else {
            p.y = b.bottom;
            p.vy = Math.abs(p.vy) * 0.1;
          }
        }
      }
    }
  }

  _doAttack(p) {
    const wd = C.WEAPONS[p.heldWeapon];
    if (!wd) return;
    p.attackCooldown = wd.cooldown;

    if (wd.category === 'melee') {
      // Melee hit scan
      for (const [, target] of this.players) {
        if (target.id === p.id || target.team === p.team || !target.alive || target.isGhost) continue;
        const dx = (target.x + C.PLAYER_W/2) - (p.x + C.PLAYER_W/2);
        const dy = (target.y + C.PLAYER_H/2) - (p.y + C.PLAYER_H/2);
        if (Math.abs(dx) < wd.range && Math.abs(dy) < 55 && Math.sign(dx) === p.facing) {
          const dmg = wd.damage * this.settings.damageMult;
          const kb = wd.knockback * this.settings.knockbackMult;
          this._applyDamage(target, dmg, Math.sign(dx) * kb * 0.6, -kb * 0.3, p);
        }
      }
      // Wallbreaker perk: break fragile blocks
      if (p.ability === 'wallbreaker' && p.abilityActive) {
        this._breakBlocks(p);
      }
      this.broadcast({ type: 'attack_anim', id: p.id });
    } else if (wd.category === 'gun') {
      p.ammo--;
      if (p.ammo <= 0) { this._dropWeapon(p, true); }

      const pellets = wd.pellets || 1;
      for (let i = 0; i < pellets; i++) {
        const spread = wd.spread || 0;
        const angle = (Math.random() - 0.5) * spread * 2;
        const speed = wd.speed;
        this.projectiles.push({
          id: this.nextProjId++,
          ownerId: p.id,
          team: p.team,
          x: p.x + C.PLAYER_W / 2,
          y: p.y + C.PLAYER_H * 0.4,
          vx: p.facing * speed * Math.cos(angle),
          vy: -speed * Math.sin(angle) * 0.03,
          damage: wd.damage * this.settings.damageMult,
          knockback: wd.knockback * this.settings.knockbackMult,
          aoe: wd.aoe || 0,
          range: wd.range,
          dist: 0,
          weapon: p.heldWeapon,
        });
      }
      // Recoil
      p.vx -= p.facing * wd.recoil * 0.4;
      this.broadcast({ type: 'attack_anim', id: p.id, ammo: p.ammo });
    } else if (wd.category === 'throwable') {
      p.ammo--;
      const throwSpeed = wd.speed;
      this.throwables.push({
        id: this.nextProjId++,
        ownerId: p.id,
        team: p.team,
        x: p.x + C.PLAYER_W / 2,
        y: p.y + C.PLAYER_H * 0.3,
        vx: p.facing * throwSpeed * 0.85,
        vy: -throwSpeed * 0.45,
        weapon: p.heldWeapon,
        fuse: wd.fuseTime,
        damage: wd.damage * this.settings.damageMult,
        aoe: wd.aoe,
        knockback: wd.knockback * this.settings.knockbackMult,
        burnTime: wd.burnTime || 0,
        burnDamage: wd.burnDamage || 0,
      });
      if (p.ammo <= 0) this._dropWeapon(p, true);
    }
  }

  _useAbility(p) {
    const ab = p.ability;
    p.abilityCooldown = C.ABILITIES[ab]?.cooldown || 10;

    if (ab === 'impel') {
      p.vx = p.facing * 35 * C.BLOCK;
      p.invincible = 0.15;
      p.abilityActive = true;
      p.abilityTimer = 0.15;
      this.broadcast({ type: 'ability_used', id: p.id, ability: ab });
    } else if (ab === 'upsurge') {
      p.vy = -1400 * this.settings.jumpMult;
      p.jumpsLeft = 0;
      p.abilityActive = true;
      p.abilityTimer = 0.05;
      this.broadcast({ type: 'ability_used', id: p.id, ability: ab });
    } else if (ab === 'wallbreaker') {
      p.abilityActive = true;
      p.abilityTimer = 0.6;
      // Enhanced punch
      for (const [, target] of this.players) {
        if (target.id === p.id || target.team === p.team || !target.alive || target.isGhost) continue;
        const dx = (target.x + C.PLAYER_W/2) - (p.x + C.PLAYER_W/2);
        const dy = (target.y + C.PLAYER_H/2) - (p.y + C.PLAYER_H/2);
        if (Math.abs(dx) < 80 && Math.abs(dy) < 55 && Math.sign(dx) === p.facing) {
          this._applyDamage(target, 35 * this.settings.damageMult,
            Math.sign(dx) * 700 * this.settings.knockbackMult,
            -300 * this.settings.knockbackMult, p);
        }
      }
      this.broadcast({ type: 'ability_used', id: p.id, ability: ab });
    }
  }

  _updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;
      proj.dist += Math.hypot(proj.vx, proj.vy) * dt;

      let remove = proj.dist > proj.range;

      // Block collision
      if (!remove) {
        for (const b of this.mapBlocks) {
          if (proj.x >= b.x && proj.x <= b.right && proj.y >= b.y && proj.y <= b.bottom) {
            if (proj.aoe > 0) this._explode(proj.x, proj.y, proj.aoe, proj.damage, proj.knockback, proj.ownerId, proj.team);
            remove = true;
            break;
          }
        }
      }

      // Player hit
      if (!remove) {
        for (const [, target] of this.players) {
          if (target.id === proj.ownerId || target.team === proj.team || !target.alive || target.isGhost) continue;
          if (proj.x >= target.x && proj.x <= target.x + C.PLAYER_W &&
              proj.y >= target.y && proj.y <= target.y + C.PLAYER_H) {
            if (proj.aoe > 0) {
              this._explode(proj.x, proj.y, proj.aoe, proj.damage, proj.knockback, proj.ownerId, proj.team);
            } else {
              this._applyDamage(target, proj.damage,
                Math.sign(proj.vx) * proj.knockback * 0.4, -proj.knockback * 0.2,
                this.players.get(proj.ownerId));
            }
            remove = true;
            break;
          }
        }
      }

      if (remove) this.projectiles.splice(i, 1);
    }
  }

  _updateThrowables(dt) {
    for (let i = this.throwables.length - 1; i >= 0; i--) {
      const t = this.throwables[i];
      t.vy += C.GRAVITY * 0.7 * dt;
      t.x += t.vx * dt;
      t.y += t.vy * dt;

      // Block bounce
      for (const b of this.mapBlocks) {
        if (t.x >= b.x - 8 && t.x <= b.right + 8 && t.y >= b.y - 8 && t.y <= b.bottom + 8) {
          t.vx *= -0.4;
          t.vy *= -0.5;
          t.y = Math.min(t.y, b.y - 8);
          break;
        }
      }

      if (t.fuse > 0) t.fuse -= dt;

      // Detonate condition: fuse expired, or shuriken immediate hit
      const C_w = C.WEAPONS[t.weapon];
      let detonate = t.fuse <= 0;
      if (!detonate && C_w && C_w.name === 'Shuriken') {
        // Shuriken hits on contact
        for (const [, target] of this.players) {
          if (target.id === t.ownerId || target.team === t.team || !target.alive) continue;
          const dx = (target.x + C.PLAYER_W/2) - t.x;
          const dy = (target.y + C.PLAYER_H/2) - t.y;
          if (Math.hypot(dx, dy) < 28) {
            this._applyDamage(target, t.damage,
              Math.sign(t.vx) * t.knockback * 0.4, -t.knockback * 0.15,
              this.players.get(t.ownerId));
            detonate = true;
            break;
          }
        }
      }

      if (detonate) {
        if (t.aoe > 0) {
          this._explode(t.x, t.y, t.aoe, t.damage, t.knockback, t.ownerId, t.team);
        }
        if (t.burnTime > 0) {
          this.fires.push({ x: t.x, y: t.y, radius: t.aoe || 55, life: t.burnTime, burnDamage: t.burnDamage, ownerId: t.ownerId, team: t.team });
        }
        this.broadcast({ type: 'explode', x: t.x, y: t.y, aoe: t.aoe || 50 });
        this.throwables.splice(i, 1);
      }
    }
  }

  _updateFires(dt) {
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.life -= dt;
      if (f.life <= 0) { this.fires.splice(i, 1); continue; }

      for (const [, p] of this.players) {
        if (!p.alive || p.team === f.team) continue;
        const dx = (p.x + C.PLAYER_W/2) - f.x;
        const dy = (p.y + C.PLAYER_H/2) - f.y;
        if (Math.hypot(dx, dy) < f.radius) {
          p.health -= f.burnDamage * dt;
          if (p.health <= 0) this._killPlayer(p, this.players.get(f.ownerId));
        }
      }
    }
  }

  _explode(x, y, radius, damage, knockback, ownerId, team) {
    this.broadcast({ type: 'explode', x, y, aoe: radius });
    for (const [, target] of this.players) {
      if (target.team === team || !target.alive || target.isGhost) continue;
      const dx = (target.x + C.PLAYER_W/2) - x;
      const dy = (target.y + C.PLAYER_H/2) - y;
      const dist = Math.hypot(dx, dy);
      if (dist < radius + C.PLAYER_W) {
        const falloff = 1 - dist / (radius + C.PLAYER_W);
        const kbDir = dist < 1 ? 1 : dx / dist;
        this._applyDamage(target,
          damage * falloff,
          kbDir * knockback * falloff * 0.8,
          -(knockback * falloff * 0.5),
          this.players.get(ownerId));
      }
    }
  }

  _applyDamage(target, dmg, kbx, kby, attacker) {
    if (!target.alive || target.isGhost || target.invincible > 0) return;
    target.health -= dmg;
    target.vx += kbx;
    target.vy += kby;
    target.hitFlash = 0.15;

    this.broadcast({ type: 'damage', id: target.id, hp: Math.max(0, target.health), kbx, kby });

    if (target.health <= 0) {
      this._killPlayer(target, attacker);
    }
  }

  _killPlayer(p, attacker) {
    p.health = 0;
    p.lives--;
    p.deaths++;
    if (attacker) {
      attacker.kills++;
      // Team score
      this.teamScores[attacker.team] = (this.teamScores[attacker.team] || 0) + 1;
    }

    const killEntry = {
      killer: attacker?.name || null,
      killerTeam: attacker?.team || null,
      victim: p.name,
      victimTeam: p.team,
    };
    this.killFeed.unshift(killEntry);
    if (this.killFeed.length > 5) this.killFeed.pop();
    this.broadcast({ type: 'kill', ...killEntry, teamScores: this.teamScores });

    if (p.lives <= 0) {
      p.alive = false;
      p.isGhost = true;
      this._dropWeapon(p, true);
      this.broadcast({ type: 'player_eliminated', id: p.id });
      this._checkEndCondition();
    } else {
      p.alive = false;
      this._dropWeapon(p, true);
      p.respawnTimer = 2.5;
      this.broadcast({ type: 'player_died', id: p.id, lives: p.lives, respawnIn: 2.5 });
    }
  }

  _respawn(p) {
    const spawn = this._getSpawnPoint(p.team);
    p.x = spawn.x; p.y = spawn.y;
    p.vx = 0; p.vy = 0;
    p.health = p.maxHealth;
    p.alive = true;
    p.onGround = false;
    p.jumpsLeft = 2;
    p.respawnTimer = 0;
    p.invincible = 1.5;
    this.broadcast({ type: 'respawn', id: p.id, x: p.x, y: p.y, lives: p.lives });
  }

  _dropWeapon(p, silent = false) {
    if (!p.heldWeapon) return;
    const drop = {
      id: this.dropIdCounter++,
      weaponKey: p.heldWeapon,
      x: p.x + C.PLAYER_W / 2,
      y: p.y,
    };
    this.weaponDrops.push(drop);
    if (!silent) this.broadcast({ type: 'drop_created', drop });
    p.heldWeapon = null;
    p.ammo = 0;
  }

  _giveWeapon(p, drop) {
    if (p.heldWeapon) this._dropWeapon(p, true);
    p.heldWeapon = drop.weaponKey;
    const wd = C.WEAPONS[drop.weaponKey];
    p.ammo = wd.ammo || 999;
    if (p.ws) p.ws.send(JSON.stringify({ type: 'pickup', weapon: drop.weaponKey, ammo: p.ammo }));
  }

  _spawnWeaponDrop() {
    const allowedWeapons = this.settings.weaponSet.length
      ? this.settings.weaponSet
      : Object.keys(C.WEAPONS);

    // Weighted random by dropRate
    const pool = [];
    for (const k of allowedWeapons) {
      const wd = C.WEAPONS[k];
      if (wd) for (let i = 0; i < (wd.dropRate || 1); i++) pool.push(k);
    }
    if (!pool.length) return;
    const weaponKey = pool[Math.floor(Math.random() * pool.length)];

    // Pick a random platform's top to spawn above
    const platforms = this.mapBlocks.filter(b => b.type === 'platform');
    let x, y;
    if (platforms.length > 0) {
      const plat = platforms[Math.floor(Math.random() * platforms.length)];
      x = plat.x + Math.random() * plat.w;
      y = plat.y - 120; // drop from above the platform
    } else {
      const mapPx = this.map.width * C.BLOCK;
      x = 80 + Math.random() * (mapPx - 160);
      y = -80;
    }

    const drop = { id: this.dropIdCounter++, weaponKey, x, y, vy: 0 };
    this.weaponDrops.push(drop);
    this.broadcast({ type: 'drop_created', drop });
  }

  // ─── SNAPSHOT ────────────────────────────────────────────────────────────
  _sendSnapshot() {
    const snap = {
      type: 'snapshot',
      t: Date.now(),
      players: [],
      projectiles: this.projectiles.map(p => ({ id: p.id, x: p.x, y: p.y, weapon: p.weapon })),
      throwables: this.throwables.map(t => ({ id: t.id, x: t.x, y: t.y, weapon: t.weapon, fuse: t.fuse })),
      fires: this.fires.map(f => ({ x: f.x, y: f.y, r: f.radius, life: f.life })),
      drops: this.weaponDrops.map(d => ({ id: d.id, x: Math.round(d.x), y: Math.round(d.y), w: d.weaponKey, falling: d.vy > 10 })),
    };

    for (const [, p] of this.players) {
      snap.players.push({
        id: p.id,
        x: Math.round(p.x),
        y: Math.round(p.y),
        vx: Math.round(p.vx),
        vy: Math.round(p.vy),
        facing: p.facing,
        alive: p.alive,
        isGhost: p.isGhost,
        onGround: p.onGround,
        health: Math.round(p.health),
        lives: p.lives,
        weapon: p.heldWeapon,
        ammo: p.ammo,
        ability: p.ability,
        abilityCooldown: Math.round(p.abilityCooldown * 10) / 10,
        abilityActive: p.abilityActive,
        attackCooldown: Math.round(p.attackCooldown * 100) / 100,
        invincible: p.invincible > 0,
        kills: p.kills,
        deaths: p.deaths,
        team: p.team,
        skin: p.skin,
        name: p.name,
        seq: p.seq,
      });
    }

    this.broadcast(snap);
  }

  // ─── INPUT HANDLER ────────────────────────────────────────────────────────
  handleInput(id, msg) {
    const p = this.players.get(id);
    if (!p) return;

    p.inputs.left   = !!msg.left;
    p.inputs.right  = !!msg.right;
    p.inputs.attack = !!msg.attack;
    p.inputs.ability = !!msg.ability;
    p.inputs.pickup = !!msg.pickup;
    p.inputs.drop   = !!msg.drop;
    p.inputs.down   = !!msg.down;
    p.seq = msg.seq || 0;

    // Jump: only trigger once per press
    if (msg.jump && !p._prevJump) {
      this._handleJump(p);
    }
    p._prevJump = !!msg.jump;
    p.inputs.jump = !!msg.jump;
  }

  _handleJump(p) {
    if (!p.alive || p.isGhost) return;
    if (p.jumpsLeft > 0) {
      const vel = p.jumpsLeft === 2 ? C.JUMP_VEL : C.DOUBLE_JUMP_VEL;
      p.vy = vel * this.settings.jumpMult;
      p.jumpsLeft--;
    }
  }

  // ─── HELPERS ─────────────────────────────────────────────────────────────
  _assignTeam(pref) {
    const isTeamMode = this.mode.startsWith('teams');
    if (!isTeamMode) return 'red'; // FFA everyone is their own color via skin

    const teamSizes = {};
    for (const [, p] of this.players) {
      teamSizes[p.team] = (teamSizes[p.team] || 0) + 1;
    }

    // If pref is valid and not too full, use it
    if (pref && C.TEAM_COLORS[pref]) {
      const allowedTeams = this.mode === 'teams2v2' || this.mode === 'teams3v3' || this.mode === 'teams4v4'
        ? ['red', 'blue'] : Object.keys(C.TEAM_COLORS);
      if (allowedTeams.includes(pref) && (teamSizes[pref] || 0) < 4) return pref;
    }

    // Auto-balance
    const allowed = ['red', 'blue'];
    let smallest = allowed[0];
    for (const t of allowed) {
      if ((teamSizes[t] || 0) < (teamSizes[smallest] || 0)) smallest = t;
    }
    return smallest;
  }

  _getSpawnPoint(team) {
    if (!this.map) return { x: 200, y: 100 };
    const mapW = this.map.width * C.BLOCK;
    const spawnY = (this.map.height - 4) * C.BLOCK;
    if (team === 'red')  return { x: 60 + Math.random() * 80,         y: spawnY };
    if (team === 'blue') return { x: mapW - 140 + Math.random() * 80, y: spawnY };
    return { x: mapW / 2 - 40 + Math.random() * 80, y: spawnY };
  }

  _buildMapBlocks() {
    this.mapBlocks = this.map.blocks.map(b => ({
      x:     b.x * C.BLOCK,
      y:     b.y * C.BLOCK,
      w:     C.BLOCK,
      h:     C.BLOCK,
      type:  b.type,
      right:  b.x * C.BLOCK + C.BLOCK,
      bottom: b.y * C.BLOCK + C.BLOCK,
    }));
  }

  _resetAllPlayers() {
    for (const [, p] of this.players) {
      p.lives = this.settings.lives;
      p.health = p.maxHealth;
      p.alive = true;
      p.isGhost = false;
      p.kills = 0;
      p.deaths = 0;
      p.heldWeapon = null;
      p.ammo = 0;
      p.attackCooldown = 0;
      p.abilityCooldown = 0;
      p.abilityActive = false;
      p.abilityTimer = 0;
      p.respawnTimer = 0;
      p.invincible = 1.5;
      const sp = this._getSpawnPoint(p.team);
      p.x = sp.x; p.y = sp.y;
      p.vx = 0; p.vy = 0;
      p.onGround = false;
      p.jumpsLeft = 2;
      p.facing = p.team === 'blue' ? -1 : 1;
    }
    this.weaponDrops = [];
    this.projectiles = [];
    this.throwables = [];
    this.fires = [];
    this.teamScores = { red: 0, blue: 0 };
  }

  _checkEndCondition() {
    if (!this.started) return;
    const isTeamMode = this.mode.startsWith('teams');

    if (isTeamMode) {
      const redAlive = [...this.players.values()].filter(p => p.team === 'red' && p.lives > 0);
      const blueAlive = [...this.players.values()].filter(p => p.team === 'blue' && p.lives > 0);
      if (redAlive.length === 0 && blueAlive.length > 0) return this._endGame('blue');
      if (blueAlive.length === 0 && redAlive.length > 0) return this._endGame('red');
    } else {
      const alive = [...this.players.values()].filter(p => p.lives > 0);
      if (alive.length <= 1) return this._endGame(alive[0]?.id || null);
    }
  }

  _endGame(winner) {
    this.stop();
    this.started = false;

    const scores = [...this.players.values()].map(p => ({
      id: p.id, name: p.name, team: p.team,
      kills: p.kills, deaths: p.deaths, lives: p.lives,
    })).sort((a, b) => b.kills - a.kills);

    this.broadcast({ type: 'game_over', winner, scores, teamScores: this.teamScores });

    // Restart lobby after 8s for private rooms
    if (this.isPrivate) {
      setTimeout(() => {
        for (const [, p] of this.players) {
          p.ready = false;
          p.kills = 0;
          p.deaths = 0;
        }
        this.broadcast({ type: 'lobby', players: this._serializeAllPlayers() });
      }, 8000);
    } else {
      // Public room: destroy after game
      setTimeout(() => {
        for (const [, p] of this.players) p.ws.close();
      }, 10000);
    }
  }

  _breakBlocks(p) {
    // Wallbreaker: destroy blocks directly in front
    const bx = Math.floor((p.x + (p.facing > 0 ? C.PLAYER_W + 5 : -5)) / C.BLOCK);
    const byTop = Math.floor(p.y / C.BLOCK);
    const byBot = Math.floor((p.y + C.PLAYER_H - 1) / C.BLOCK);
    for (let by = byTop; by <= byBot; by++) {
      const idx = this.mapBlocks.findIndex(b =>
        Math.floor(b.x / C.BLOCK) === bx && Math.floor(b.y / C.BLOCK) === by && b.type !== 'solid'
      );
      if (idx !== -1) {
        this.mapBlocks.splice(idx, 1);
        this.broadcast({ type: 'block_broken', bx, by });
      }
    }
  }

  _allReady() {
    if (this.players.size < 2) return false;
    for (const [, p] of this.players) {
      if (!p.ready) return false;
    }
    return true;
  }

  _pickMap() {
    const mapKeys = Object.keys(C.MAPS);
    return mapKeys[Math.floor(Math.random() * mapKeys.length)];
  }

  _checkAutoStart() {
    // Public rooms: auto-start when all ready and 2+ players, or 1 player after 15s
    if (this.started) return;
    const minP = this.isPrivate ? 1 : 2;
    if (this.players.size >= minP && this._allReady()) this._startCountdown();
  }

  // ─── SERIALIZE ───────────────────────────────────────────────────────────
  _serializePlayer(p) {
    return {
      id: p.id, name: p.name, team: p.team, skin: p.skin,
      ability: p.ability, lives: p.lives, ready: p.ready,
      kills: p.kills, deaths: p.deaths,
    };
  }

  _serializeAllPlayers() {
    return [...this.players.values()].map(p => this._serializePlayer(p));
  }

  broadcast(msg, excludeId = null) {
    const str = JSON.stringify(msg);
    for (const [id, p] of this.players) {
      if (id === excludeId) continue;
      if (p.ws.readyState === 1) p.ws.send(str);
    }
  }
}

module.exports = GameRoom;
