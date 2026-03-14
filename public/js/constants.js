// Shared constants for server and client
const C = {
  // Physics
  GRAVITY: 2800,
  JUMP_VEL: -760,
  DOUBLE_JUMP_VEL: -640,
  MOVE_SPEED: 320,
  FRICTION_GROUND: 0.72,
  FRICTION_AIR: 0.94,

  // Block size
  BLOCK: 40,

  // Player size (in pixels)
  PLAYER_W: 28,
  PLAYER_H: 44,

  // Game tick rate
  TICK_RATE: 60,

  // Lives
  DEFAULT_LIVES: 5,

  // Weapon spawn interval (ms)
  WEAPON_SPAWN_INTERVAL: 3500,

  // Abilities
  ABILITIES: {
    impel: { name: 'Impel', cooldown: 10, description: 'Dash 5 blocks in facing direction, briefly invincible' },
    upsurge: { name: 'Upsurge', cooldown: 9, description: 'Launch upward with great force' },
    wallbreaker: { name: 'Wallbreaker', cooldown: 10, description: 'Punch with enormous force, break blocks' },
  },

  // Weapons
  WEAPONS: {
    // ── GUNS ──────────────────────────────────────────────────────
    revolver: {
      name: 'Revolver', category: 'gun',
      damage: 28, ammo: 6, cooldown: 0.55, speed: 820,
      knockback: 140, recoil: 60, range: 900,
      color: '#b0b0b0', dropRate: 5
    },
    rifle: {
      name: 'Rifle', category: 'gun',
      damage: 38, ammo: 8, cooldown: 0.72, speed: 1050,
      knockback: 100, recoil: 40, range: 1200,
      color: '#7a9a6a', dropRate: 3
    },
    shotgun: {
      name: 'Shotgun', category: 'gun',
      damage: 17, ammo: 4, cooldown: 0.4, speed: 700,
      pellets: 6, spread: 0.22,
      knockback: 280, recoil: 120, range: 500,
      color: '#8a7050', dropRate: 4
    },
    semi_auto_shotgun: {
      name: 'Semi-Auto Shotgun', category: 'gun',
      damage: 14, ammo: 6, cooldown: 0.25, speed: 680,
      pellets: 5, spread: 0.28,
      knockback: 200, recoil: 90, range: 450,
      color: '#a06040', dropRate: 3
    },
    smg: {
      name: 'SMG', category: 'gun',
      damage: 15, ammo: 20, cooldown: 0.14, speed: 780,
      knockback: 60, recoil: 30, range: 700,
      color: '#6090b0', dropRate: 3
    },
    sniper: {
      name: 'Sniper', category: 'gun',
      damage: 72, ammo: 3, cooldown: 1.4, speed: 1400,
      knockback: 220, recoil: 200, range: 2000,
      color: '#50a050', dropRate: 2
    },
    bazooka: {
      name: 'Bazooka', category: 'gun',
      damage: 65, ammo: 2, cooldown: 1.6, speed: 480,
      knockback: 600, recoil: 300, range: 1100,
      aoe: 90, color: '#c04020', dropRate: 2
    },
    // ── MELEE ─────────────────────────────────────────────────────
    katana: {
      name: 'Katana', category: 'melee',
      damage: 22, cooldown: 0.3, range: 90,
      knockback: 200, speedMult: 0.8,
      color: '#e0e0f0', dropRate: 3
    },
    greatsword: {
      name: 'Greatsword', category: 'melee',
      damage: 38, cooldown: 0.65, range: 110,
      knockback: 420, speedMult: 0.75,
      color: '#d0c0a0', dropRate: 2
    },
    pitchfork: {
      name: 'Pitchfork', category: 'melee',
      damage: 28, cooldown: 0.45, range: 100,
      knockback: 260, speedMult: 0.85,
      color: '#c07040', dropRate: 3
    },
    hammer: {
      name: 'Hammer', category: 'melee',
      damage: 45, cooldown: 0.85, range: 85,
      knockback: 560, speedMult: 0.7,
      color: '#a08060', dropRate: 2
    },
    // ── THROWABLES ────────────────────────────────────────────────
    grenade: {
      name: 'Grenade', category: 'throwable',
      damage: 55, ammo: 2, cooldown: 0.8, speed: 600,
      fuseTime: 1.8, aoe: 100,
      knockback: 500, color: '#60a060', dropRate: 3
    },
    shuriken: {
      name: 'Shuriken', category: 'throwable',
      damage: 18, ammo: 5, cooldown: 0.2, speed: 900,
      knockback: 120, range: 800,
      color: '#a0a0c0', dropRate: 4
    },
    molotov: {
      name: 'Molotov', category: 'throwable',
      damage: 12, ammo: 1, cooldown: 0.5, speed: 520,
      fuseTime: 0, aoe: 70, burnTime: 3.5, burnDamage: 8,
      knockback: 200, color: '#e08020', dropRate: 2
    },
  },

  // Maps
  MAPS: {
    battlefun: {
      name: 'Battlefun',
      width: 50, height: 20,
      bg: '#1a1a2e',
      blocks: [
        // Ground
        ...rect(0,18,50,2,'solid'),
        // Platforms
        ...rect(5,14,8,1,'platform'), ...rect(18,14,8,1,'platform'), ...rect(32,14,8,1,'platform'),
        ...rect(12,10,10,1,'platform'), ...rect(28,10,10,1,'platform'),
        ...rect(20,6,10,1,'platform'),
        // Walls
        ...rect(0,0,1,18,'solid'), ...rect(49,0,1,18,'solid'),
      ]
    },
    showdown: {
      name: 'Showdown',
      width: 44, height: 18,
      bg: '#0d1b2a',
      blocks: [
        ...rect(0,16,44,2,'solid'),
        ...rect(0,0,1,16,'solid'), ...rect(43,0,1,16,'solid'),
        ...rect(7,12,10,1,'platform'), ...rect(27,12,10,1,'platform'),
        ...rect(16,8,12,1,'platform'),
        ...rect(4,4,8,1,'platform'), ...rect(32,4,8,1,'platform'),
      ]
    },
    tubular: {
      name: 'Tubular',
      width: 46, height: 22,
      bg: '#1a2a1a',
      blocks: [
        ...rect(0,20,46,2,'solid'),
        ...rect(0,0,1,20,'solid'), ...rect(45,0,1,20,'solid'),
        ...rect(0,10,5,1,'platform'), ...rect(41,10,5,1,'platform'),
        ...rect(10,15,8,1,'platform'), ...rect(28,15,8,1,'platform'),
        ...rect(18,11,10,1,'platform'),
        ...rect(8,6,10,1,'platform'), ...rect(28,6,10,1,'platform'),
        ...rect(19,2,8,1,'platform'),
      ]
    },
    vertigo: {
      name: 'Vertigo',
      width: 40, height: 28,
      bg: '#0a0a1a',
      blocks: [
        ...rect(0,26,40,2,'solid'),
        ...rect(0,0,2,26,'solid'), ...rect(38,0,2,26,'solid'),
        ...rect(5,20,8,1,'platform'), ...rect(27,20,8,1,'platform'),
        ...rect(15,15,10,1,'platform'),
        ...rect(4,10,7,1,'platform'), ...rect(29,10,7,1,'platform'),
        ...rect(14,5,12,1,'platform'),
        ...rect(18,1,4,1,'platform'),
      ]
    },
  },

  // Teams
  TEAM_COLORS: {
    red:    '#e84057',
    blue:   '#4488ff',
    green:  '#44cc77',
    orange: '#ff8833',
    purple: '#aa44ff',
    yellow: '#ffcc22',
  },

  // Skin colors (hats/body combos)
  SKINS: [
    { body: '#e8a87c', hat: '#3a3a5e' },
    { body: '#7cb8e8', hat: '#5e3a3a' },
    { body: '#a8e87c', hat: '#3a5e3a' },
    { body: '#e87ca8', hat: '#5e3a5e' },
    { body: '#e8d87c', hat: '#5e4a3a' },
    { body: '#c87ce8', hat: '#3a5e5e' },
    { body: '#7ce8d8', hat: '#4a3a5e' },
    { body: '#e8987c', hat: '#2a4a3a' },
  ],
};

// Helper to generate a rectangle of blocks
function rect(x, y, w, h, type) {
  const blocks = [];
  for (let bx = x; bx < x + w; bx++) {
    for (let by = y; by < y + h; by++) {
      blocks.push({ x: bx, y: by, type });
    }
  }
  return blocks;
}

if (typeof module !== 'undefined') {
  module.exports = C;
} else {
  window.C = C;
}
