// Depth Crawl — shared constants, biomes, monsters, boons, sprites, and math helpers

// ---------- tuning ----------
export const TICK_MS = 30
export const STEP_TIME = 0.22
export const TURN_TIME = 0.2
export const BUMP_TIME = 0.16
export const WAIT_TIME = 0.18
export const FOV_PLANE = 0.66
export const COL_WIDTHS = [6, 4, 3, 2, 8, 10] // 6 stays at index 0 for existing saves
export const MAX_DEPTH = 24
export const SWIPE_MIN = 26
export const MW = 19
export const MH = 19
export const MAP_CELL = 4

export const RING_MEET = 0.6
export const RING_END = 0.85
export const RING_R0 = 80
export const RING_RT = 26
export const RING_WINDOW = 0.085

export const START_HP = 20
export const START_ATK = 3
export const START_TORCH = 120
export const STEPS_PER_FUEL = 4
export const AWAKE_RANGE = 6

export const DX = [1, 0, -1, 0] // 0 east, 1 south, 2 west, 3 north
export const DY = [0, 1, 0, -1]

// ---------- colours ----------
export const BG = 0x000000
export const WHITE = 0xffffff
export const DIM = 0x8a8170
export const GOLD = 0xffd84d
export const CYAN = 0x4de0ff
export const RED = 0xff5c5c
export const GREEN = 0x4dd06a
export const ORANGE = 0xffa03a
export const PURPLE = 0xc078ff
export const PANEL = 0x15120e
export const PANEL_ON = 0x2a2116
export const EDGE = 0x5a4a32
export const BAR_BACK = 0x2a241d

export const WOOD = [0x8c5a2e, 0x6e4724]
export const WOOD_SEAM = [0x3e2812, 0x301e0e]
export const IRON = [0x2a2d33, 0x202328]
export const IRON_BAR = [0x7a808a, 0x5e646c]
export const FOG_LEVELS = 24

// ---------- biomes (cycle every 3 floors) ----------
export const BIOMES = [
  {
    name: 'CRYPT',
    stone: [0x9a8a72, 0x766a58],
    seam: [0x4a4236, 0x3a342b],
    crack: [0x5a4e3e, 0x463c30],
    ceil: 0x3a3128,
    floor: 0x4a3e30
  },
  {
    name: 'MOSSY CATACOMBS',
    stone: [0x6e8568, 0x52664e],
    seam: [0x324030, 0x263224],
    crack: [0x46543c, 0x36422e],
    ceil: 0x283626,
    floor: 0x34422e
  },
  {
    name: 'FROST VAULT',
    stone: [0x768fa8, 0x5a7086],
    seam: [0x364656, 0x2a3846],
    crack: [0x4a5e72, 0x3a4b5c],
    ceil: 0x24303e,
    floor: 0x304052
  },
  {
    name: 'OBSIDIAN DEPTHS',
    stone: [0x6c5860, 0x52424a],
    seam: [0x36242a, 0x281a20],
    crack: [0x7a382c, 0x5e2a20],
    ceil: 0x342024,
    floor: 0x442a26
  }
]

export function getBiome(depth) {
  return BIOMES[Math.floor((Math.max(1, depth) - 1) / 3) % BIOMES.length]
}

// ---------- monsters ----------
export const MONS = {
  rat: { name: 'RAT', hp: 3, dmg: 1, every: 1 },
  slime: { name: 'SLIME', hp: 6, dmg: 2, every: 2, splits: true },
  slimelet: { name: 'SLIMELET', hp: 2, dmg: 1, every: 1 },
  wisp: { name: 'SHADOW WISP', hp: 4, dmg: 1, every: 1, drain: 14 },
  skeleton: { name: 'SKELETON', hp: 8, dmg: 5, every: 1, heavy: true },
  mimic: { name: 'MIMIC', hp: 10, dmg: 4, every: 1, mimic: true },
  brute: { name: 'BRUTE', hp: 15, dmg: 8, every: 2, heavy: true },
  warden: { name: 'CRYPT WARDEN', hp: 26, dmg: 9, every: 2, heavy: true, boss: true }
}

// ---------- boons ----------
export const BOONS = [
  { id: 'blade', name: 'SHARPER BLADE', desc: '+1 attack damage', ok: () => true, apply: (r) => (r.atk += 1) },
  { id: 'hide', name: 'TOUGH HIDE', desc: '+6 max HP and heal 6', ok: () => true, apply: (r) => { r.maxHp += 6; r.hp = Math.min(r.maxHp, r.hp + 6) } },
  { id: 'shield', name: 'IRON SHIELD', desc: 'Take 1 less damage per hit', ok: (r) => r.armor < 3, apply: (r) => (r.armor += 1) },
  { id: 'torch', name: 'BRIGHTER TORCH', desc: '+40 torch fuel, refilled', ok: () => true, apply: (r) => { r.torchMax += 40; r.torch = r.torchMax } },
  { id: 'hand', name: 'STEADY HAND', desc: 'Wider timing for crits and blocks', ok: (r) => r.luck < 3, apply: (r) => (r.luck += 1) },
  { id: 'belt', name: 'POTION BELT', desc: '+2 healing potions', ok: () => true, apply: (r) => (r.potions += 2) },
  { id: 'thirst', name: 'BLOODTHIRST', desc: 'Heal 2 HP on every kill', ok: (r) => r.vamp < 3, apply: (r) => (r.vamp += 1) },
  { id: 'rest', name: 'REST', desc: 'Heal to full HP', ok: (r) => r.hp < r.maxHp, apply: (r) => (r.hp = r.maxHp) },
  { id: 'purse', name: 'FAT PURSE', desc: '+25 gold', ok: () => true, apply: (r) => (r.gold += 25) }
]

export const HOWTO = [
  ['MOVING', 'Swipe up to step forward, down to step back, left or right to turn. Or tap the view: sides turn, upper middle steps forward, lower middle steps back. Tap the minimap to spin 180°.\n\nFind the gold key, open the wooden door and step into the blue portal to go deeper.\n\nTap II at the top to pause.'],
  ['FIGHTING', 'Walk into a monster to attack. A gold ring shrinks: tap as it meets the inner ring for a critical hit.\n\nSkeletons, brutes and wardens glow red before a heavy blow. Back away, or tap the red ring to block it.\n\nShadow Wisps drain torch fuel. Some chests are Mimics!'],
  ['SURVIVING', 'Your torch burns every turn. Oil refills it, and walking in real life does too: ' + STEPS_PER_FUEL + ' steps = 1 fuel.\n\nWalk into glowing Shrines for risky bargains, or Merchants to spend gold. Spikes rise every other turn. Cracked walls hide treasure.']
]

export const VIB_DEFAULT = { on: true, power: 1, combat: true, beat: true, events: true }
export const POWER_NAMES = ['SOFT', 'NORMAL', 'STRONG']

// ---------- shared helpers ----------
export function solid(c) {
  return c === '#' || c === 'D' || c === 'C' || c === 'G'
}

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v
}

export function ease(k) {
  k = clamp(k, 0, 1)
  return k * k * (3 - 2 * k)
}

export function scale(c, k) {
  const r = Math.round(((c >> 16) & 255) * k)
  const g = Math.round(((c >> 8) & 255) * k)
  const b = Math.round((c & 255) * k)
  return (r << 16) | (g << 8) | b
}

export function mix(a, b, k) {
  const r = Math.round(((a >> 16) & 255) * (1 - k) + ((b >> 16) & 255) * k)
  const g = Math.round(((a >> 8) & 255) * (1 - k) + ((b >> 8) & 255) * k)
  const bl = Math.round((a & 255) * (1 - k) + (b & 255) * k)
  return (r << 16) | (g << 8) | bl
}

export function mulberry32(a) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------- sprites ----------
function dome(u, cx, rx, hgt, color) {
  const du = (u - cx) / rx
  if (Math.abs(du) > 1) return null
  const h = hgt * Math.sqrt(1 - du * du)
  return [1 - h, 1, color]
}

function band(out, u, u0, u1, v0, v1, color) {
  if (u >= u0 && u < u1) out.push([v0, v1, color])
}

function keyShape(u) {
  const out = []
  const du = (u - 0.5) / 0.16
  if (Math.abs(du) <= 1) {
    const half = Math.sqrt(1 - du * du) * 0.16
    const inner = Math.abs(du) < 0.5 ? Math.sqrt(1 - (du / 0.5) * (du / 0.5)) * 0.07 : 0
    if (inner > 0) {
      out.push([0.3 - half, 0.3 - inner, GOLD])
      out.push([0.3 + inner, 0.3 + half, GOLD])
    } else out.push([0.3 - half, 0.3 + half, GOLD])
  }
  band(out, u, 0.45, 0.55, 0.46, 0.92, 0xe0b030)
  if (u > 0.55 && u <= 0.68) {
    out.push([0.74, 0.8, 0xe0b030])
    out.push([0.85, 0.92, 0xe0b030])
  }
  return out
}

function exitShape(u) {
  const du = Math.abs(u - 0.5) / 0.5
  if (du > 1) return []
  const top = 0.3 * (1 - Math.sqrt(1 - du * du))
  if (du > 0.72) return [[top, 1, CYAN]]
  const innerTop = 0.3 * (1 - Math.sqrt(Math.max(0, 1 - (du / 0.72) * (du / 0.72)))) + 0.12
  return [
    [top, innerTop, CYAN],
    [innerTop, 1, mix(0x123a6a, 0x2a7ac0, 1 - du)]
  ]
}

function goldShape(u) {
  const out = []
  const d = dome(u, 0.5, 0.4, 0.38, 0xd4a020)
  if (d) out.push(d)
  const t = dome(u, 0.45, 0.18, 0.3, GOLD)
  if (t) out.push([t[0], t[0] + 0.08, 0xfff0a0])
  return out
}

function bottleShape(color) {
  return (u) => {
    const out = []
    band(out, u, 0.42, 0.58, 0.06, 0.14, 0x8c5a2e)
    band(out, u, 0.44, 0.56, 0.14, 0.4, 0xd8d8e0)
    const du = (u - 0.5) / 0.32
    if (Math.abs(du) <= 1) {
      const h = Math.sqrt(1 - du * du) * 0.3
      out.push([0.68 - h, 0.68 + h, color])
      if (du < -0.2 && du > -0.6) out.push([0.6 - h * 0.5, 0.64 - h * 0.5, WHITE])
    }
    return out
  }
}

function chestShape(u) {
  const out = []
  if (u < 0.08 || u > 0.92) return out
  out.push([0.3, 0.5, 0x8c5a2e])
  out.push([0.5, 0.57, GOLD])
  out.push([0.57, 1, 0x6e4724])
  band(out, u, 0.44, 0.56, 0.45, 0.66, 0xffe070)
  return out
}

function shrineShape(u) {
  const out = []
  // stone pedestal
  band(out, u, 0.2, 0.8, 0.86, 1, 0x6e6a64)
  band(out, u, 0.28, 0.72, 0.48, 0.86, 0x56524e)
  band(out, u, 0.22, 0.78, 0.42, 0.48, 0x7c7870)
  // glowing rune flame
  const du = (u - 0.5) / 0.22
  if (Math.abs(du) <= 1) {
    const h = 0.28 * Math.sqrt(1 - du * du)
    out.push([0.42 - h, 0.42, PURPLE])
    if (Math.abs(du) < 0.45) out.push([0.42 - h * 0.55, 0.42, WHITE])
  }
  return out
}

function merchantShape(u) {
  const out = []
  // hood & cloak
  const du = (u - 0.5) / 0.2
  if (Math.abs(du) <= 1) {
    const h = 0.16 * Math.sqrt(1 - du * du)
    out.push([0.22 - h, 0.26, 0x2c4e6e])
  }
  band(out, u, 0.36, 0.64, 0.16, 0.26, 0x161a24)
  band(out, u, 0.42, 0.46, 0.19, 0.22, GOLD)
  band(out, u, 0.54, 0.58, 0.19, 0.22, GOLD)
  band(out, u, 0.22, 0.78, 0.26, 1, 0x2c4e6e)
  band(out, u, 0.44, 0.56, 0.3, 1, 0x8c5a2e)
  band(out, u, 0.24, 0.76, 0.56, 0.62, GOLD)
  // lantern
  band(out, u, 0.8, 0.92, 0.42, 0.58, ORANGE)
  band(out, u, 0.83, 0.89, 0.46, 0.54, 0xfff0a0)
  return out
}

function leverShape(u, it) {
  const out = []
  band(out, u, 0.3, 0.7, 0.86, 1, 0x60646c)
  const dir = it.on ? 1 : -1
  const t = ((u - 0.5) * dir) / 0.25
  if (t >= -0.1 && t <= 1) {
    const v = 0.86 - 0.5 * clamp(t, 0, 1)
    out.push([v - 0.05, v + 0.05, 0x8c5a2e])
  }
  const kx = 0.5 + dir * 0.27
  band(out, u, kx - 0.06, kx + 0.06, 0.28, 0.4, it.on ? GREEN : RED)
  return out
}

function spikesShape(u, it, ctx) {
  if (!ctx || !ctx.spikesUp) {
    const hole = (u * 5) % 1 > 0.35 && (u * 5) % 1 < 0.65
    return [[0.94, 1, hole ? 0x202226 : 0x555a60]]
  }
  const tri = (u * 5) % 1
  const h = 1 - Math.abs(tri - 0.5) * 2
  return [
    [1 - 0.5 * h, 0.95, 0xc0c4cc],
    [0.95, 1, 0x555a60]
  ]
}

function ratShape(u) {
  const out = []
  const du = (u - 0.45) / 0.33
  if (Math.abs(du) <= 1) {
    const h = 0.16 * Math.sqrt(1 - du * du)
    out.push([0.84 - h * 1.4, 0.84 + h * 0.8, 0x7a6a5a])
  }
  band(out, u, 0.16, 0.24, 0.66, 0.74, 0xc08a8a)
  band(out, u, 0.15, 0.2, 0.76, 0.8, RED)
  band(out, u, 0.78, 1, 0.9, 0.93, 0xc08a8a)
  return out
}

function slimeShape(u) {
  const out = []
  const d = dome(u, 0.5, 0.46, 0.62, 0x4dd06a)
  if (d) {
    out.push(d)
    const hl = dome(u, 0.38, 0.12, 0.5, 0xa0f0b0)
    if (hl) out.push([hl[0] + 0.04, hl[0] + 0.12, 0xa0f0b0])
  }
  band(out, u, 0.34, 0.42, 0.58, 0.68, 0x103018)
  band(out, u, 0.58, 0.66, 0.58, 0.68, 0x103018)
  return out
}

function wispShape(u) {
  const out = []
  const du = (u - 0.5) / 0.36
  if (Math.abs(du) <= 1) {
    const h = 0.34 * Math.sqrt(1 - du * du)
    out.push([0.46 - h, 0.46 + h, 0x6a38a8])
    if (Math.abs(du) < 0.6) out.push([0.46 - h * 0.55, 0.46 + h * 0.55, CYAN])
  }
  band(out, u, 0.38, 0.44, 0.42, 0.48, WHITE)
  band(out, u, 0.56, 0.62, 0.42, 0.48, WHITE)
  return out
}

function mimicShape(u) {
  const out = []
  if (u < 0.08 || u > 0.92) return out
  // open lid
  out.push([0.16, 0.34, 0x8c5a2e])
  out.push([0.34, 0.38, GOLD])
  // dark maw + teeth + eyes
  out.push([0.38, 0.64, 0x240a0e])
  if (((u * 8) % 1) < 0.45) {
    out.push([0.38, 0.46, WHITE])
    out.push([0.56, 0.64, WHITE])
  }
  band(out, u, 0.28, 0.36, 0.22, 0.28, RED)
  band(out, u, 0.64, 0.72, 0.22, 0.28, RED)
  // lower box
  out.push([0.64, 1, 0x6e4724])
  band(out, u, 0.44, 0.56, 0.64, 0.78, GOLD)
  return out
}

function skeletonShape(u) {
  const out = []
  const BONE = 0xe8e2d0
  band(out, u, 0.38, 0.62, 0.0, 0.18, BONE)
  if (u >= 0.42 && u < 0.47) out.push([0.06, 0.11, 0x201a14])
  if (u >= 0.53 && u < 0.58) out.push([0.06, 0.11, 0x201a14])
  band(out, u, 0.47, 0.53, 0.18, 0.6, BONE)
  if (u >= 0.33 && u < 0.67) {
    out.push([0.24, 0.27, BONE])
    out.push([0.31, 0.34, BONE])
    out.push([0.38, 0.41, BONE])
  }
  band(out, u, 0.38, 0.62, 0.58, 0.64, BONE)
  band(out, u, 0.38, 0.44, 0.64, 1, BONE)
  band(out, u, 0.56, 0.62, 0.64, 1, BONE)
  band(out, u, 0.26, 0.32, 0.22, 0.56, BONE)
  band(out, u, 0.68, 0.74, 0.22, 0.56, BONE)
  band(out, u, 0.76, 0.8, 0.02, 0.56, 0xa0a8b4)
  band(out, u, 0.72, 0.84, 0.5, 0.54, 0x8c5a2e)
  return out
}

function bruteShape(u) {
  const out = []
  const SKIN = 0x8a7a4a
  band(out, u, 0.2, 0.8, 0.26, 0.76, SKIN)
  band(out, u, 0.22, 0.78, 0.5, 0.56, 0x5a3a20)
  band(out, u, 0.38, 0.62, 0.04, 0.27, SKIN)
  if (u >= 0.42 && u < 0.48) out.push([0.12, 0.16, 0xffe050])
  if (u >= 0.52 && u < 0.58) out.push([0.12, 0.16, 0xffe050])
  band(out, u, 0.42, 0.58, 0.2, 0.23, 0x3a2a14)
  band(out, u, 0.25, 0.42, 0.76, 1, 0x6a5a34)
  band(out, u, 0.58, 0.75, 0.76, 1, 0x6a5a34)
  band(out, u, 0.07, 0.2, 0.28, 0.66, SKIN)
  band(out, u, 0.8, 0.93, 0.28, 0.66, SKIN)
  band(out, u, 0.86, 0.98, 0.0, 0.44, 0x6e4724)
  return out
}

function wardenShape(u) {
  const out = []
  const ARMOR = 0x3c3e48
  const TRIM = 0xc8a030
  band(out, u, 0.34, 0.39, 0.0, 0.12, TRIM)
  band(out, u, 0.61, 0.66, 0.0, 0.12, TRIM)
  band(out, u, 0.38, 0.62, 0.06, 0.24, ARMOR)
  if (u >= 0.42 && u < 0.47) out.push([0.13, 0.17, RED])
  if (u >= 0.53 && u < 0.58) out.push([0.13, 0.17, RED])
  band(out, u, 0.14, 0.86, 0.24, 0.36, ARMOR)
  band(out, u, 0.14, 0.86, 0.24, 0.27, TRIM)
  band(out, u, 0.24, 0.76, 0.36, 0.74, ARMOR)
  band(out, u, 0.46, 0.54, 0.36, 0.68, TRIM)
  band(out, u, 0.22, 0.44, 0.74, 1, 0x262830)
  band(out, u, 0.56, 0.78, 0.74, 1, 0x262830)
  band(out, u, 0.84, 0.92, 0.02, 0.62, 0xb8c0cc)
  band(out, u, 0.78, 0.98, 0.58, 0.63, TRIM)
  band(out, u, 0.86, 0.9, 0.63, 0.76, 0x6e4724)
  return out
}

export const SPRITES = {
  key: { shape: keyShape, size: 0.42, lift: 0.18, glow: 0.5 },
  exit: { shape: exitShape, size: 0.85, lift: 0, glow: 0.6 },
  gold: { shape: goldShape, size: 0.32, lift: 0, glow: 0.35 },
  potion: { shape: bottleShape(0xe0403a), size: 0.34, lift: 0, glow: 0.35 },
  oil: { shape: bottleShape(0xe0a030), size: 0.34, lift: 0, glow: 0.35 },
  chest: { shape: chestShape, size: 0.55, lift: 0, glow: 0.3 },
  shrine: { shape: shrineShape, size: 0.68, lift: 0, glow: 0.45 },
  merchant: { shape: merchantShape, size: 0.85, lift: 0, glow: 0.35 },
  lever: { shape: leverShape, size: 0.6, lift: 0, glow: 0.25 },
  spikes: { shape: spikesShape, size: 0.8, lift: 0, glow: 0 },
  rat: { shape: ratShape, size: 0.5, lift: 0, glow: 0 },
  slime: { shape: slimeShape, size: 0.7, lift: 0, glow: 0 },
  slimelet: { shape: slimeShape, size: 0.42, lift: 0, glow: 0 },
  wisp: { shape: wispShape, size: 0.45, lift: 0.22, glow: 0.55 },
  mimic: { shape: mimicShape, size: 0.6, lift: 0, glow: 0.2 },
  skeleton: { shape: skeletonShape, size: 0.86, lift: 0, glow: 0 },
  brute: { shape: bruteShape, size: 0.96, lift: 0, glow: 0 },
  warden: { shape: wardenShape, size: 1.0, lift: 0, glow: 0.15 }
}

// ---------- baked sprite columns ----------
export const SPRITE_SLICES = 256
export const BAKED_SLICE_PX = 2

function bakeShape(fn) {
  const table = new Array(SPRITE_SLICES)
  for (let i = 0; i < SPRITE_SLICES; i++) table[i] = fn((i + 0.5) / SPRITE_SLICES)
  return table
}

export const BAKED = {}
for (const k in SPRITES) {
  if (k === 'lever' || k === 'spikes') continue // these depend on their own state
  BAKED[k] = bakeShape(SPRITES[k].shape)
  SPRITES[k].baked = BAKED[k]
}