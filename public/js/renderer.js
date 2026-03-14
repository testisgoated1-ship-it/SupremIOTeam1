/* renderer.js — Canvas2D rendering for Suprem Teams */
(function() {

const BLOCK = 40;

// Weapon drop icons drawn as simple shapes
function drawWeaponIcon(ctx, key, x, y, size) {
  const wd = C.WEAPONS[key];
  if (!wd) return;
  ctx.save();
  ctx.fillStyle = wd.color || '#aaa';
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1.5;

  if (wd.category === 'gun') {
    // Gun silhouette
    ctx.beginPath();
    ctx.roundRect(x - size*0.7, y - size*0.2, size*1.4, size*0.4, 2);
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(x - size*0.2, y - size*0.5, size*0.4, size*0.3, 1);
    ctx.fill();
  } else if (wd.category === 'melee') {
    ctx.beginPath();
    ctx.moveTo(x - size*0.1, y + size*0.7);
    ctx.lineTo(x + size*0.1, y + size*0.7);
    ctx.lineTo(x + size*0.3, y - size*0.7);
    ctx.lineTo(x - size*0.3, y - size*0.7);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(x, y, size*0.5, 0, Math.PI*2);
    ctx.fill(); ctx.stroke();
    // fuse
    ctx.strokeStyle = wd.color || '#aaa';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y - size*0.5); ctx.lineTo(x + size*0.3, y - size*0.8); ctx.stroke();
  }
  ctx.restore();
}

// Draw a player character (matches suprem.io boxy pixel style)
function drawPlayer(ctx, p, selfId, camX, camY, scale) {
  const skin = C.SKINS[p.skin] || C.SKINS[0];
  const teamColor = C.TEAM_COLORS[p.team] || '#aaaaaa';
  const alpha = p.isGhost ? 0.38 : (p.invincible ? (0.5 + 0.5 * Math.sin(Date.now() / 60)) : 1.0);

  ctx.save();
  ctx.globalAlpha = alpha;

  const sx = p.x - camX;
  const sy = p.y - camY;
  const pw = C.PLAYER_W;
  const ph = C.PLAYER_H;

  // Shadow
  if (!p.isGhost) {
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.beginPath();
    ctx.ellipse(sx + pw/2, sy + ph + 2, pw*0.5, 4, 0, 0, Math.PI*2);
    ctx.fill();
  }

  // Body
  ctx.fillStyle = skin.body;
  ctx.fillRect(sx + 4, sy + 14, pw - 8, ph - 14);

  // Team color stripe on chest
  ctx.fillStyle = teamColor;
  ctx.fillRect(sx + 5, sy + 16, pw - 10, 6);

  // Legs
  ctx.fillStyle = '#3a3a5a';
  ctx.fillRect(sx + 5,    sy + ph - 10, 8, 10);
  ctx.fillRect(sx + pw-13, sy + ph - 10, 8, 10);

  // Head
  ctx.fillStyle = skin.body;
  ctx.fillRect(sx + 3, sy + 3, pw - 6, 14);

  // Hat
  ctx.fillStyle = skin.hat;
  ctx.fillRect(sx + 2, sy, pw - 4, 8);

  // Eyes
  const eyeOffX = p.facing > 0 ? 6 : pw - 10;
  ctx.fillStyle = '#000';
  ctx.fillRect(sx + eyeOffX, sy + 6, 4, 4);
  ctx.fillStyle = '#fff';
  ctx.fillRect(sx + eyeOffX + (p.facing > 0 ? 1 : -1), sy + 6, 2, 2);

  // Weapon in hand
  if (p.weapon && !p.isGhost) {
    const wd = C.WEAPONS[p.weapon];
    if (wd) {
      const wx = p.facing > 0 ? sx + pw - 4 : sx - 14;
      const wy = sy + 18;
      ctx.save();
      ctx.translate(wx + (p.facing > 0 ? 0 : 14), wy + 6);
      ctx.scale(p.facing, 1);
      ctx.fillStyle = wd.color || '#ccc';
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1;
      if (wd.category === 'gun') {
        ctx.beginPath();
        ctx.roundRect(-2, -4, 20, 8, 2);
        ctx.fill(); ctx.stroke();
        ctx.beginPath();
        ctx.roundRect(2, -8, 8, 5, 1);
        ctx.fill();
      } else if (wd.category === 'melee') {
        ctx.beginPath();
        ctx.moveTo(-2, 12); ctx.lineTo(2, 12);
        ctx.lineTo(4, -16); ctx.lineTo(-4, -16);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(4, 0, 7, 0, Math.PI*2); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Name tag
  ctx.save();
  ctx.font = 'bold 10px "Exo 2", sans-serif';
  ctx.textAlign = 'center';
  const nameW = ctx.measureText(p.name).width + 10;
  const tagX = sx + pw/2 - nameW/2;
  const tagY = sy - 18;

  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.beginPath();
  ctx.roundRect(tagX, tagY, nameW, 13, 3);
  ctx.fill();

  // Self indicator
  if (p.id === selfId) {
    ctx.fillStyle = '#fff';
  } else {
    ctx.fillStyle = teamColor;
  }
  ctx.fillText(p.name, sx + pw/2, tagY + 10);
  ctx.restore();

  // HP bar (below name)
  if (!p.isGhost && p.health < 100) {
    const bw = 36; const bh = 4;
    const bx = sx + pw/2 - bw/2;
    const by = sy - 7;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(bx, by, bw, bh);
    const pct = Math.max(0, p.health) / 100;
    ctx.fillStyle = pct > 0.5 ? '#44dd66' : pct > 0.25 ? '#ffcc22' : '#ff3344';
    ctx.fillRect(bx, by, bw * pct, bh);
  }

  // Ability flash (Impel translucency handled by globalAlpha)
  if (p.abilityActive && p.ability === 'wallbreaker') {
    ctx.fillStyle = 'rgba(255,136,68,0.3)';
    ctx.fillRect(sx, sy, pw, ph);
  }

  ctx.restore();
}

function drawBlock(ctx, b, camX, camY, mapBg) {
  const x = b.x - camX;
  const y = b.y - camY;
  const W = BLOCK;

  if (b.type === 'platform') {
    // Thin platform
    ctx.fillStyle = '#3a3a6a';
    ctx.fillRect(x, y, W, W);
    ctx.fillStyle = '#5a5aaa';
    ctx.fillRect(x, y, W, 5);
    // Edge highlight
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(x, y, W, 2);
  } else {
    // Solid block
    ctx.fillStyle = '#222240';
    ctx.fillRect(x, y, W, W);
    // Top face
    ctx.fillStyle = '#32325c';
    ctx.fillRect(x, y, W, 6);
    // Grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, W, W);
  }
}

function drawProjectile(ctx, proj, camX, camY) {
  const wd = C.WEAPONS[proj.weapon];
  const color = wd ? wd.color : '#fff';
  ctx.save();
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(proj.x - camX, proj.y - camY, 4, 0, Math.PI*2);
  ctx.fill();
  ctx.restore();
}

function drawThrowable(ctx, t, camX, camY) {
  const wd = C.WEAPONS[t.weapon];
  const color = wd ? wd.color : '#aaa';
  ctx.save();
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(t.x - camX, t.y - camY, 7, 0, Math.PI*2);
  ctx.fill();
  // Fuse spark
  if (t.fuse > 0) {
    ctx.fillStyle = '#ffcc22';
    ctx.beginPath();
    ctx.arc(t.x - camX, t.y - camY - 7, 3, 0, Math.PI*2);
    ctx.fill();
  }
  ctx.restore();
}

function drawDrop(ctx, drop, camX, camY, t) {
  const bob = Math.sin(t * 0.003 + drop.id) * 4;
  const x = drop.x - camX;
  const y = drop.y - camY + bob;
  const wd = C.WEAPONS[drop.w];
  if (!wd) return;

  // Glow halo
  ctx.save();
  ctx.shadowColor = wd.color || '#fff';
  ctx.shadowBlur = 14;
  drawWeaponIcon(ctx, drop.w, x, y, 10);
  ctx.restore();

  // Label
  ctx.save();
  ctx.font = 'bold 9px "Exo 2", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = wd.color || '#ccc';
  ctx.fillText(wd.name, x, y - 16);
  ctx.restore();
}

function drawFire(ctx, fire, camX, camY, t) {
  const x = fire.x - camX, y = fire.y - camY;
  const r = fire.r;
  ctx.save();
  ctx.globalAlpha = 0.5 + 0.3 * Math.sin(t * 0.008);
  const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, 'rgba(255,180,40,0.7)');
  grad.addColorStop(0.5, 'rgba(255,80,10,0.4)');
  grad.addColorStop(1, 'rgba(255,40,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI*2);
  ctx.fill();
  ctx.restore();
}

function drawExplosion(ctx, exp, camX, camY) {
  const prog = 1 - exp.life / exp.maxLife;
  const r = exp.aoe * prog * 1.5;
  ctx.save();
  ctx.globalAlpha = (1 - prog) * 0.9;
  ctx.fillStyle = `rgba(255,${Math.floor(180*(1-prog))},40,1)`;
  ctx.shadowColor = '#ff8820';
  ctx.shadowBlur = 30;
  ctx.beginPath();
  ctx.arc(exp.x - camX, exp.y - camY, r, 0, Math.PI*2);
  ctx.fill();
  ctx.restore();
}

function drawBackground(ctx, mapData, camX, camY, W, H) {
  // Sky
  ctx.fillStyle = mapData.bg || '#0e0e18';
  ctx.fillRect(0, 0, W, H);

  // Parallax grid
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.016)';
  ctx.lineWidth = 1;
  const offX = (camX * 0.3) % 80, offY = (camY * 0.3) % 80;
  for (let x = -offX; x < W; x += 80) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke(); }
  for (let y = -offY; y < H; y += 80) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke(); }
  ctx.restore();
}

// Export
window.Renderer = {
  drawBackground,
  drawBlock,
  drawPlayer,
  drawProjectile,
  drawThrowable,
  drawDrop,
  drawFire,
  drawExplosion,
  drawWeaponIcon,
};

})();
