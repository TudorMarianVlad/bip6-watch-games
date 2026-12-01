// Depth Crawl — a first-person roguelite dungeon crawler for Zepp OS (API 4.0, built for Amazfit Bip 6)

import { createWidget, widget, event, prop, align, text_style, setStatusBarVisible } from '@zos/ui'
import { getDeviceInfo } from '@zos/device'
import { setPageBrightTime, resetPageBrightTime } from '@zos/display'
import { onGesture, offGesture, GESTURE_UP, GESTURE_DOWN, GESTURE_LEFT, GESTURE_RIGHT } from '@zos/interaction'
import { LocalStorage } from '@zos/storage'
import { Time, Step, Vibrator, VIBRATOR_SCENE_SHORT_LIGHT, VIBRATOR_SCENE_SHORT_STRONG, VIBRATOR_SCENE_SHORT_MIDDLE } from '@zos/sensor'

import {
  TICK_MS, STEP_TIME, TURN_TIME, BUMP_TIME, WAIT_TIME, FOV_PLANE, COL_WIDTHS, SWIPE_MIN, MW, MH, MAP_CELL,
  RING_MEET, RING_END, RING_R0, RING_RT, RING_WINDOW,
  START_HP, START_ATK, START_TORCH, STEPS_PER_FUEL, AWAKE_RANGE, DX, DY,
  BG, WHITE, DIM, GOLD, CYAN, RED, GREEN, ORANGE, PURPLE, PANEL, PANEL_ON, EDGE, BAR_BACK,
  MONS, BOONS, HOWTO, VIB_DEFAULT, POWER_NAMES, BIOMES,
  getBiome, solid, clamp, ease, scale
} from './data.js'
import { genFloor, makeMon } from './gen.js'
import { render, drawAutomap, fogLevel, clearShadeCache } from './render.js'

// ---------- module state ----------
let W, H, VY, VH, HOR
let cv = null
let mapCv = null
let timer = null
let running = false
let timeSensor = null
let stepSensor = null
let vibrator = null
let storage = null
let lastTick = 0
let step = 'start'

let screen = 'menu' // menu | howto | play | boon | dead | pause | shrine | merchant | records | settings | confirm | reset
let phase = 'idle' // idle | anim | ring
let howPage = 0

function defaultMeta() {
  return {
    best: 0,
    bestGold: 0,
    daily: { day: 0, best: 0 },
    lastSteps: -1,
    stepBank: 0,
    col: 0,
    idleHQ: false,
    runs: 0,
    totalKills: 0,
    wardensSlain: 0,
    mimicsSlain: 0,
    totalStepsFuel: 0,
    vib: Object.assign({}, VIB_DEFAULT)
  }
}
let meta = defaultMeta()
let run = null
let map = []
let seen = []
let items = []
let mons = []
let pending = []
const P = { x: 1, y: 1, face: 0 }
const cam = { x: 1.5, y: 1.5, a: 0 }
let anim = null
let ring = null
let queued = null
let dirty = true
let mapDirty = true
let touch = null
let lastGesture = { t: 0, dir: '' }
let msgUntil = 0
let floatUntil = 0
let flashUntil = 0
let lastStepPoll = 0
let colW = COL_WIDTHS[0]
let fogC = 0.18
let lightBucket = -1
let lightBiome = -1
let overlayActions = []
let overlayBack = null
let overlayOutside = null
let overlayPanel = null
let lastFlicker = 0
let boonChoices = []
let boonFromChest = false
let chestPending = false
let mapX0 = 0
let mapY0 = 0

const ui = {}

// ---------- helpers ----------
function now() {
  try {
    if (!timeSensor) timeSensor = new Time()
    return timeSensor.getTime()
  } catch (e) {
    return Date.now()
  }
}

function dayKey() {
  try {
    if (!timeSensor) timeSensor = new Time()
    return timeSensor.getFullYear() * 10000 + timeSensor.getMonth() * 100 + timeSensor.getDate()
  } catch (e) {
    const d = new Date()
    return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
  }
}

function buzz(kind, cat) {
  const v = meta.vib
  if (!v.on) return
  if (cat === 'combat' ? !v.combat : cat === 'beat' ? !v.beat : cat === 'test' ? false : !v.events) return
  const lvl = clamp((kind === 'strong' ? 2 : kind === 'mid' ? 1 : 0) + v.power - 1, 0, 2)
  try {
    if (!vibrator) vibrator = new Vibrator()
    const mode = lvl === 2 ? VIBRATOR_SCENE_SHORT_STRONG : lvl === 1 ? VIBRATOR_SCENE_SHORT_MIDDLE : VIBRATOR_SCENE_SHORT_LIGHT
    vibrator.stop()
    vibrator.start({ mode })
  } catch (e) {
    // no vibration: play silently
  }
}

function heartbeat() {
  buzz('light', 'beat')
  try {
    setTimeout(() => buzz('light', 'beat'), 230)
  } catch (e) {
    // one beat is enough
  }
}

function readSteps() {
  try {
    if (!stepSensor) stepSensor = new Step()
    const v = stepSensor.getCurrent()
    return typeof v === 'number' ? v : -1
  } catch (e) {
    return -1
  }
}

// ---------- widgets ----------
function wrap(w, color) {
  return { w, v: true, t: null, c: color === undefined ? null : color, m: null }
}
function mkText(x, y, w, h, size, color, wrapText, alignH) {
  const opts = { x, y, w, h, text: '', text_size: size, color, align_h: alignH === undefined ? align.CENTER_H : alignH, align_v: align.CENTER_V }
  if (wrapText) opts.text_style = text_style.WRAP
  return wrap(createWidget(widget.TEXT, opts), color)
}
function mkRect(x, y, w, h, color, radius) {
  return wrap(createWidget(widget.FILL_RECT, { x, y, w, h, radius: radius || 0, color }), color)
}
function mkStroke(x, y, w, h, color, radius, lw) {
  return wrap(createWidget(widget.STROKE_RECT, { x, y, w, h, radius: radius || 0, line_width: lw || 2, color }), color)
}
function setText(o, value) {
  if (o.t === value) return
  o.t = value
  o.w.setProperty(prop.TEXT, value)
}
function setColor(o, value) {
  if (o.c === value) return
  o.c = value
  o.w.setProperty(prop.COLOR, value)
}
function setVisible(o, value) {
  if (o.v === value) return
  o.v = value
  o.w.setProperty(prop.VISIBLE, value)
}
function setMore(o, values, sig) {
  const key = sig || JSON.stringify(values)
  if (o.m === key) return
  o.m = key
  o.w.setProperty(prop.MORE, values)
}
function setBar(o, x, y, fullW, h, frac, color) {
  const w = Math.max(0, Math.round(fullW * clamp(frac, 0, 1)))
  setVisible(o, w > 0)
  if (w > 0) setMore(o, { x, y, w, h, radius: Math.min(h / 2, w / 2), color })
}
function inBox(x, y, b) {
  return x >= b[0] && x < b[0] + b[2] && y >= b[1] && y < b[1] + b[3]
}

// ---------- map queries ----------
function cell(x, y) {
  if (x < 0 || y < 0 || x >= MW || y >= MH) return '#'
  return map[y][x]
}

function itemAt(x, y) {
  for (let i = 0; i < items.length; i++) if (items[i].x === x && items[i].y === y) return items[i]
  return null
}

function monAt(x, y) {
  for (let i = 0; i < mons.length; i++) if (mons[i].x === x && mons[i].y === y) return mons[i]
  return null
}

function solidItem(it) {
  return it && (it.k === 'chest' || it.k === 'lever' || it.k === 'shrine' || it.k === 'merchant')
}

function spikesUp() {
  return run && run.turn % 2 === 0
}

// ---------- runs and floors ----------
function baseRun() {
  return {
    daily: false,
    day: dayKey(),
    seed: 0,
    depth: 1,
    hp: START_HP,
    maxHp: START_HP,
    atk: START_ATK,
    armor: 0,
    luck: 0,
    vamp: 0,
    torch: START_TORCH,
    torchMax: START_TORCH,
    potions: 1,
    gold: 0,
    key: false,
    kills: 0,
    turn: 0,
    steps: 0,
    beatTurn: -9,
    dead: false,
    rerolls: 0
  }
}

function newRun(daily) {
  const day = dayKey()
  run = baseRun()
  run.daily = !!daily
  run.day = day
  run.seed = daily ? day * 7919 : Math.floor(Math.random() * 1e9)
  meta.runs++
  saveMeta()
  chestPending = false
  lastStepPollReset()
  enterFloor()
}

function lastStepPollReset() {
  const s = readSteps()
  if (s >= 0) meta.lastSteps = s
  meta.stepBank = 0
}

function enterFloor() {
  const f = genFloor(run.depth, run.seed + run.depth * 1013)
  map = f.g
  items = f.items
  mons = f.mons
  seen = []
  for (let y = 0; y < MH; y++) seen.push(new Array(MW).fill(false))
  P.x = f.sx
  P.y = f.sy
  P.face = f.face
  run.key = false
  chestPending = false
  clearShadeCache()
  resetView()
  setScreen('play')
  const biome = getBiome(run.depth)
  if (f.hasBoss) say('FLOOR ' + run.depth + ' · WARDEN!', RED, 2.2)
  else say('FLOOR ' + run.depth + ' · ' + biome.name, GOLD, 1.8)
  setVisible(ui.hint, run.depth === 1)
  recordBest()
  saveRun()
}

function recordBest() {
  if (!run) return
  let changed = false
  if (run.depth > meta.best) {
    meta.best = run.depth
    changed = true
  }
  if (run.gold > meta.bestGold) {
    meta.bestGold = run.gold
    changed = true
  }
  if (run.daily) {
    if (meta.daily.day !== run.day) meta.daily = { day: run.day, best: 0 }
    if (run.depth > meta.daily.best) {
      meta.daily.best = run.depth
      changed = true
    }
  }
  if (changed) saveMeta()
}

function resetView() {
  cam.x = P.x + 0.5
  cam.y = P.y + 0.5
  cam.a = P.face * (Math.PI / 2)
  anim = null
  ring = null
  queued = null
  pending = []
  phase = 'idle'
  lightBucket = -1
  lightBiome = -1
  dirty = true
  mapDirty = true
  hideRings()
  updateLight()
  updateHud()
  updateFoe()
}

// ---------- saving ----------
const SAVE_VERSION = 2

function loadMeta() {
  let raw = ''
  try {
    raw = storage.getItem('meta', '') || ''
  } catch (e) {
    raw = ''
  }
  if (raw) {
    try {
      const m = JSON.parse(raw)
      if (m && typeof m === 'object') Object.assign(meta, m)
    } catch (e) {
      console.log('DEPTH CRAWL bad meta: ' + e)
    }
  }
  const d = defaultMeta()
  const fixNum = (k, min) => {
    if (typeof meta[k] !== 'number' || !isFinite(meta[k]) || meta[k] < min) meta[k] = d[k]
  }
  fixNum('best', 0)
  fixNum('bestGold', 0)
  fixNum('stepBank', 0)
  fixNum('runs', 0)
  fixNum('totalKills', 0)
  fixNum('wardensSlain', 0)
  fixNum('mimicsSlain', 0)
  fixNum('totalStepsFuel', 0)
  meta.daily = meta.daily && typeof meta.daily === 'object' ? { day: Number(meta.daily.day) || 0, best: Number(meta.daily.best) || 0 } : d.daily
  if (typeof meta.lastSteps !== 'number' || !isFinite(meta.lastSteps)) meta.lastSteps = -1
  if (typeof meta.col !== 'number' || !isFinite(meta.col)) meta.col = 0
  meta.col = ((meta.col % COL_WIDTHS.length) + COL_WIDTHS.length) % COL_WIDTHS.length
  meta.idleHQ = !!meta.idleHQ
  meta.vib = Object.assign({}, VIB_DEFAULT, meta.vib && typeof meta.vib === 'object' ? meta.vib : {})
  colW = COL_WIDTHS[meta.col]
}

function saveMeta() {
  try {
    storage.setItem('meta', JSON.stringify(meta))
  } catch (e) {
    console.log('DEPTH CRAWL could not save meta: ' + e)
  }
}

function clearSavedRun() {
  try {
    storage.removeItem('run')
  } catch (e) {
    // nothing to clear
  }
}

function saveRun() {
  try {
    if (!run || run.dead) {
      clearSavedRun()
      return
    }
    const s = {
      v: SAVE_VERSION,
      run,
      map: map.map((r) => r.join('')),
      seen: seen.map((r) => r.map((v) => (v ? '1' : '0')).join('')),
      items,
      mons: mons.map((m) => ({ t: m.t, x: m.x, y: m.y, hp: m.hp, max: m.max, awake: m.awake, wind: m.wind, tick: m.tick })),
      p: [P.x, P.y, P.face],
      steps: { last: meta.lastSteps, bank: meta.stepBank }
    }
    storage.setItem('run', JSON.stringify(s))
  } catch (e) {
    console.log('DEPTH CRAWL could not save run: ' + e)
  }
}

function hasSavedRun() {
  try {
    return !!storage.getItem('run', '')
  } catch (e) {
    return false
  }
}

function validRun(s) {
  if (!s || typeof s !== 'object') return false
  if (s.v !== undefined && s.v !== SAVE_VERSION) return false
  const r = s.run
  if (!r || typeof r !== 'object') return false
  if (typeof r.depth !== 'number' || !isFinite(r.depth) || r.depth < 1) return false
  if (typeof r.hp !== 'number' || typeof r.maxHp !== 'number' || r.maxHp <= 0) return false
  if (typeof r.torch !== 'number' || typeof r.torchMax !== 'number' || r.torchMax <= 0) return false
  if (!Array.isArray(s.map) || s.map.length !== MH || !Array.isArray(s.seen) || s.seen.length !== MH) return false
  for (let y = 0; y < MH; y++) {
    if (typeof s.map[y] !== 'string' || s.map[y].length !== MW) return false
    if (typeof s.seen[y] !== 'string' || s.seen[y].length !== MW) return false
  }
  if (!Array.isArray(s.items) || !Array.isArray(s.mons)) return false
  if (!Array.isArray(s.p) || s.p.length < 3) return false
  if (typeof s.p[0] !== 'number' || typeof s.p[1] !== 'number' || typeof s.p[2] !== 'number') return false
  if (s.p[0] < 0 || s.p[0] >= MW || s.p[1] < 0 || s.p[1] >= MH) return false
  return true
}

function loadRun() {
  let s = null
  try {
    s = JSON.parse(storage.getItem('run', ''))
  } catch (e) {
    s = null
  }
  if (!validRun(s)) {
    console.log('DEPTH CRAWL discarding an unreadable run')
    clearSavedRun()
    run = null
    return false
  }
  try {
    run = Object.assign(baseRun(), s.run)
    map = s.map.map((r) => r.split(''))
    seen = s.seen.map((r) => r.split('').map((c) => c === '1'))
    items = s.items
    mons = s.mons.map((m) => Object.assign({ fx: m.x, fy: m.y, flash: 0 }, m))
    P.x = s.p[0]
    P.y = s.p[1]
    P.face = s.p[2]
    chestPending = false
    if (s.steps && typeof s.steps.last === 'number') meta.lastSteps = s.steps.last
    if (s.steps && typeof s.steps.bank === 'number') meta.stepBank = s.steps.bank
    clearShadeCache()
    resetView()
    setScreen('play')
    say('FLOOR ' + run.depth + ' · ' + getBiome(run.depth).name, GOLD, 1.4)
    pollSteps()
    return true
  } catch (e) {
    console.log('DEPTH CRAWL could not load run: ' + e)
    clearSavedRun()
    run = null
    return false
  }
}

// ---------- real steps refuel the torch ----------
function pollSteps() {
  lastStepPoll = now()
  const s = readSteps()
  if (s < 0) return
  if (meta.lastSteps < 0) {
    meta.lastSteps = s
    return
  }
  const delta = s >= meta.lastSteps ? s - meta.lastSteps : s
  meta.lastSteps = s
  if (!run || run.dead || delta <= 0) return
  meta.stepBank += delta
  const fuel = Math.floor(meta.stepBank / STEPS_PER_FUEL)
  if (fuel <= 0) return
  meta.stepBank -= fuel * STEPS_PER_FUEL
  const before = run.torch
  run.torch = Math.min(run.torchMax, run.torch + fuel)
  const got = run.torch - before
  if (got > 0) {
    meta.totalStepsFuel += got
    saveMeta()
  }
  if (got >= 3 && screen === 'play') say('Walking: torch +' + got, ORANGE)
  updateLight()
  updateHud()
}

// ---------- automap marker & light ----------
function updateMarker() {
  const x = mapX0 + P.x * MAP_CELL
  const y = mapY0 + P.y * MAP_CELL
  setMore(ui.me, { x: x - 1, y: y - 1, w: MAP_CELL + 2, h: MAP_CELL + 2, radius: 1, color: RED })
  setMore(ui.pip, { x: x + DX[P.face] * 4 + 1, y: y + DY[P.face] * 4 + 1, w: 2, h: 2, radius: 0, color: WHITE })
}

function updateLight() {
  if (!run) return
  const frac = run.torch / run.torchMax
  const nextFog = run.torch <= 0 ? 2.2 : 0.14 + 0.6 * (1 - frac) * (1 - frac)
  if (nextFog !== fogC) {
    fogC = nextFog
    dirty = true
  }
  const bright = run.torch <= 0 ? 0.15 : 0.35 + 0.65 * frac
  const bucket = Math.round(bright * 8)
  const bIdx = Math.floor((run.depth - 1) / 3) % BIOMES.length
  if (bucket === lightBucket && bIdx === lightBiome) return
  lightBucket = bucket
  lightBiome = bIdx
  dirty = true
  const k = bucket / 8
  const biome = getBiome(run.depth)
  for (let i = 0; i < ui.ceil.length; i++) setColor(ui.ceil[i], scale(biome.ceil, Math.pow(1 - i / ui.ceil.length, 1.8) * k))
  for (let i = 0; i < ui.floor.length; i++) setColor(ui.floor[i], scale(biome.floor, Math.pow((i + 1) / ui.floor.length, 1.8) * k))
}

// ---------- HUD ----------
function updateHud() {
  if (!run) return
  const hpFrac = run.hp / run.maxHp
  setBar(ui.hp, ui.hpBox[0], ui.hpBox[1], ui.hpBox[2], ui.hpBox[3], hpFrac, hpFrac > 0.5 ? GREEN : hpFrac > 0.25 ? GOLD : RED)
  setBar(ui.torch, ui.torchBox[0], ui.torchBox[1], ui.torchBox[2], ui.torchBox[3], run.torch / run.torchMax, run.torch > 0 ? ORANGE : RED)
  setText(ui.hpText, run.hp + '/' + run.maxHp)
  setText(ui.torchText, run.torch > 0 ? 'torch ' + Math.ceil((run.torch / run.torchMax) * 100) + '%' : 'DARK')
  setText(ui.info, (run.daily ? 'DAILY  ' : '') + 'FLOOR ' + run.depth + '  ·  ' + run.gold + ' gold')
  setText(ui.potText, 'POTION x' + run.potions)
  setColor(ui.potText, run.potions > 0 ? WHITE : DIM)
  setColor(ui.potBtn, run.potions > 0 ? 0x5a1c1c : PANEL)
  setText(ui.keyText, run.key ? 'KEY' : 'no key')
  setColor(ui.keyText, run.key ? GOLD : DIM)
  setColor(ui.keyBtn, run.key ? 0x4a3c10 : PANEL)
}

function updateFoe() {
  if (!run) return
  const m = monAt(P.x + DX[P.face], P.y + DY[P.face])
  if (!m) {
    setVisible(ui.foe, false)
    return
  }
  setText(ui.foe, MONS[m.t].name + '  ' + Math.max(0, m.hp) + '/' + m.max + (m.wind ? '  !' : ''))
  setColor(ui.foe, m.wind ? RED : MONS[m.t].boss ? GOLD : MONS[m.t].drain ? PURPLE : WHITE)
  setVisible(ui.foe, true)
}

function say(text, color, seconds) {
  setText(ui.msg, text)
  setColor(ui.msg, color || WHITE)
  setVisible(ui.msg, true)
  msgUntil = now() + (seconds || 1.6) * 1000
}

function floater(text, color) {
  setText(ui.float, text)
  setColor(ui.float, color)
  setVisible(ui.float, true)
  floatUntil = now() + 700
}

function flashRed() {
  ui.flash.forEach((o) => setVisible(o, true))
  flashUntil = now() + 220
}

// ---------- timing ring ----------
function ringWindow() {
  return RING_WINDOW + run.luck * 0.03
}

function hideRings() {
  if (!ui.ringT) return
  setVisible(ui.ringT, false)
  setVisible(ui.ringM, false)
}

function placeRing(o, r, color, lw) {
  const cx = Math.round(W / 2)
  const cy = Math.round(VY + HOR)
  r = Math.max(2, Math.round(r))
  setMore(o, { x: cx - r, y: cy - r, w: 2 * r, h: 2 * r, radius: r, line_width: lw, color }, r + ':' + color + ':' + lw)
}

function startRing(mode, m) {
  phase = 'ring'
  ring = { mode, m, t: 0 }
  const color = mode === 'strike' ? GOLD : RED
  placeRing(ui.ringT, RING_RT, mode === 'strike' ? 0x806a20 : 0x802020, 4)
  placeRing(ui.ringM, RING_R0, color, 4)
  setVisible(ui.ringT, true)
  setVisible(ui.ringM, true)
  if (mode === 'parry') say(MONS[m.t].name + ' swings! TAP to block', RED, 1)
}

function updateRing(dt) {
  ring.t += dt
  const late = ring.t > RING_MEET + ringWindow()
  const r = late ? RING_RT : RING_RT + (RING_R0 - RING_RT) * (1 - ring.t / RING_MEET)
  const good = Math.abs(ring.t - RING_MEET) <= ringWindow()
  placeRing(ui.ringM, r, good ? WHITE : late ? RED : ring.mode === 'strike' ? GOLD : RED, good ? 6 : 4)
  if (ring.t >= RING_END) resolveRing(false)
}

function resolveRing(tapped) {
  if (!ring) return
  const r = ring
  ring = null
  hideRings()
  const perfect = tapped && Math.abs(r.t - RING_MEET) <= ringWindow()
  if (r.mode === 'strike') {
    const m = r.m
    let dmg = run.atk + (Math.random() < 0.5 ? 1 : 0)
    if (perfect) {
      dmg *= 2
      floater('CRIT ' + dmg, GOLD)
      buzz('mid', 'combat')
      m.wind = 0
    } else floater('-' + dmg, WHITE)
    m.hp -= dmg
    m.flash = 0.14
    m.awake = true
    if (m.hp <= 0) kill(m)
    takeTurn()
    startAnim({ kind: 'bump', dur: BUMP_TIME, dx: DX[P.face], dy: DY[P.face], mon: true })
  } else {
    const m = r.m
    if (perfect) {
      floater('BLOCKED!', CYAN)
      buzz('light', 'combat')
    } else hurt(MONS[m.t].dmg + Math.floor((run.depth - 1) / 3))
    m.wind = 0
    updateHud()
    nextStep()
  }
}

// ---------- combat and turns ----------
function hurt(d) {
  d = Math.max(1, d - run.armor)
  run.hp -= d
  floater('-' + d, RED)
  flashRed()
  buzz('strong', 'combat')
  if (run.hp <= 0) {
    run.hp = 0
    run.dead = true
  }
  updateHud()
}

function kill(m) {
  const def = MONS[m.t]
  mons = mons.filter((o) => o !== m)
  run.kills++
  meta.totalKills++
  if (def.boss) meta.wardensSlain++
  if (def.mimic) meta.mimicsSlain++
  if (run.vamp) run.hp = Math.min(run.maxHp, run.hp + 2 * run.vamp)
  if (def.boss) {
    const bonus = 20 + run.depth * 3
    run.gold += bonus
    say(def.name + ' slain! +' + bonus + 'g', GOLD, 2)
    if (!itemAt(m.x, m.y)) items.push({ k: 'potion', x: m.x, y: m.y })
    chestPending = true
    mapDirty = true
    saveMeta()
    updateHud()
    return
  }
  if (def.mimic) {
    const loot = 18 + run.depth * 4
    if (!itemAt(m.x, m.y)) items.push({ k: 'gold', x: m.x, y: m.y, n: loot })
    else run.gold += loot
    say('MIMIC slain!', GOLD, 1.6)
    mapDirty = true
    saveMeta()
    updateHud()
    return
  }
  say(def.name + ' defeated', GREEN, 1.2)
  if (def.splits) {
    let n = 0
    for (let k = 0; k < 4 && n < 2; k++) {
      const nx = m.x + DX[k]
      const ny = m.y + DY[k]
      if (solid(cell(nx, ny)) || monAt(nx, ny) || (nx === P.x && ny === P.y) || solidItem(itemAt(nx, ny))) continue
      const s = makeMon('slimelet', nx, ny, run.depth)
      s.fx = m.x
      s.fy = m.y
      s.awake = true
      mons.push(s)
      n++
    }
    if (n) say('The slime splits!', GREEN, 1.2)
  } else if (Math.random() < 0.35 && !itemAt(m.x, m.y)) {
    items.push({ k: 'gold', x: m.x, y: m.y, n: 2 + run.depth + Math.floor(Math.random() * 4) })
  }
  updateHud()
}

function distMap() {
  const d = []
  for (let y = 0; y < MH; y++) d.push(new Array(MW).fill(-1))
  d[P.y][P.x] = 0
  const q = [P.x, P.y]
  for (let i = 0; i < q.length; i += 2) {
    const x = q[i]
    const y = q[i + 1]
    for (let k = 0; k < 4; k++) {
      const nx = x + DX[k]
      const ny = y + DY[k]
      if (d[ny] === undefined || d[ny][nx] === undefined || d[ny][nx] >= 0) continue
      if (solid(cell(nx, ny))) continue
      const it = itemAt(nx, ny)
      if (solidItem(it)) continue
      d[ny][nx] = d[y][x] + 1
      q.push(nx, ny)
    }
  }
  return d
}

function canSee(m) {
  const rx = m.x - P.x
  const ry = m.y - P.y
  const fwd = rx * DX[P.face] + ry * DY[P.face]
  const side = Math.abs(rx * -DY[P.face] + ry * DX[P.face])
  if (fwd <= 0 || side > fwd * FOV_PLANE + 0.5) return false
  const n = Math.ceil(Math.hypot(rx, ry) * 4)
  for (let i = 1; i < n; i++) {
    const x = Math.floor(P.x + 0.5 + (rx * i) / n)
    const y = Math.floor(P.y + 0.5 + (ry * i) / n)
    if (solid(cell(x, y))) return false
  }
  return fogLevel(fwd, fogC) > 1
}

function takeTurn() {
  run.turn++
  for (let i = 0; i < mons.length; i++) {
    mons[i].fx = mons[i].x
    mons[i].fy = mons[i].y
  }
  if (run.torch > 0) {
    run.torch--
    if (run.torch === 0) say('Your torch dies out...', RED, 2)
    else if (run.torch === 20) say('Your torch is flickering', ORANGE, 1.6)
  }
  const d = distMap()
  const passes = run.torch <= 0 ? 2 : 1
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < mons.length; i++) monsterAct(mons[i], d, pass)
  }
  const sp = itemAt(P.x, P.y)
  if (sp && sp.k === 'spikes' && spikesUp() && !run.dead) {
    say('Spikes!', RED, 1)
    hurt(2 + Math.floor(run.depth / 3))
  }
  let near = false
  for (let i = 0; i < mons.length; i++) {
    const m = mons[i]
    const md = d[m.y][m.x]
    if (m.awake && Math.abs(m.x - P.x) + Math.abs(m.y - P.y) <= 3 && (md < 0 || md <= 4) && !canSee(m)) near = true
  }
  if (near && run.turn - run.beatTurn >= 2 && !run.dead) {
    run.beatTurn = run.turn
    heartbeat()
  }
  if (run.turn % 25 === 0) {
    pollSteps()
    saveRun()
  }
  updateLight()
  updateHud()
}

function monsterAct(m, d, pass) {
  const def = MONS[m.t]
  const md = d[m.y][m.x]
  if (!m.awake) {
    if (md >= 0 && md <= AWAKE_RANGE) {
      m.awake = true
      if (def.boss) say(def.name + ' awakens!', RED, 1.8)
    } else return
  }
  const adjacent = Math.abs(m.x - P.x) + Math.abs(m.y - P.y) === 1
  if (adjacent) {
    if (def.heavy) {
      if (m.wind) {
        if (pass === 0 && pending.indexOf(m) < 0) pending.push(m)
      } else {
        m.wind = 1
        say(def.name + ' raises its weapon!', RED, 1.2)
      }
    } else if (!run.dead) {
      if (def.drain) {
        const before = run.torch
        run.torch = Math.max(0, run.torch - def.drain)
        if (before > 0) say('Wisp drains your torch!', PURPLE, 1.4)
        updateLight()
      }
      hurt(def.dmg + Math.floor((run.depth - 1) / 3))
    }
    return
  }
  m.wind = 0
  m.tick++
  if (def.every === 2 && m.tick % 2 === 1 && pass === 0) return
  if (md <= 0) return
  let best = null
  let bestD = md
  for (let k = 0; k < 4; k++) {
    const nx = m.x + DX[k]
    const ny = m.y + DY[k]
    const nd = d[ny] ? d[ny][nx] : -1
    if (nd < 0 || nd >= bestD) continue
    if (monAt(nx, ny) || (nx === P.x && ny === P.y)) continue
    best = [nx, ny]
    bestD = nd
  }
  if (best) {
    m.x = best[0]
    m.y = best[1]
  }
}

function startAnim(a) {
  a.t = 0
  anim = a
  phase = 'anim'
  dirty = true
}

function nextStep() {
  if (run.dead) {
    phase = 'idle'
    queued = null
    die()
    return
  }
  updateFoe()
  if (pending.length) {
    startRing('parry', pending.shift())
    return
  }
  if (chestPending) {
    chestPending = false
    phase = 'idle'
    dirty = true
    showBoons(true)
    return
  }
  phase = 'idle'
  if (queued) {
    const q = queued
    queued = null
    act(q)
  }
}

function act(action) {
  if (screen !== 'play' || !run) return
  if (phase === 'anim') {
    queued = action
    return
  }
  if (phase !== 'idle') return
  setVisible(ui.hint, false)
  const fromA = P.face * (Math.PI / 2)

  if (action === 'left' || action === 'right') {
    const d = action === 'left' ? -1 : 1
    P.face = (P.face + d + 4) % 4
    startAnim({ kind: 'turn', dur: TURN_TIME, a0: fromA, a1: fromA + d * (Math.PI / 2) })
    return
  }

  if (action === 'turn180') {
    P.face = (P.face + 2) % 4
    startAnim({ kind: 'turn', dur: 0.22, a0: fromA, a1: fromA + Math.PI })
    return
  }

  if (action === 'potion') {
    if (run.potions <= 0) {
      say('No potions', DIM, 1)
      return
    }
    if (run.hp >= run.maxHp) {
      say('Already at full health', DIM, 1)
      return
    }
    run.potions--
    const heal = Math.max(8, Math.round(run.maxHp * 0.4))
    run.hp = Math.min(run.maxHp, run.hp + heal)
    floater('+' + heal, GREEN)
    buzz('light')
    takeTurn()
    startAnim({ kind: 'wait', dur: WAIT_TIME, mon: true })
    return
  }

  const back = action === 'back'
  const dx = back ? -DX[P.face] : DX[P.face]
  const dy = back ? -DY[P.face] : DY[P.face]
  const nx = P.x + dx
  const ny = P.y + dy
  const target = cell(nx, ny)
  const m = monAt(nx, ny)
  const it = itemAt(nx, ny)

  if (m) {
    if (back) {
      bump(dx, dy)
      return
    }
    startRing('strike', m)
    return
  }
  if (!back) {
    if (target === 'D') {
      if (run.key) {
        map[ny][nx] = '.'
        mapDirty = true
        run.key = false
        say('The door creaks open', GOLD)
        buzz('mid')
        return turnPassed()
      }
      say('Locked. Find the key.', RED)
    } else if (target === 'C') {
      map[ny][nx] = '.'
      mapDirty = true
      say('The cracked wall crumbles!', GOLD)
      buzz('mid')
      return turnPassed()
    } else if (target === 'G') {
      say('Iron bars. A lever opens them.', DIM)
    } else if (it && it.k === 'lever') {
      if (!it.on) {
        it.on = true
        for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (map[y][x] === 'G') map[y][x] = '.'
        mapDirty = true
        say('Somewhere, a gate grinds open', GOLD, 2)
        buzz('mid')
        return turnPassed()
      }
      say('The lever is already pulled', DIM, 1)
    } else if (it && it.k === 'chest') {
      items = items.filter((o) => o !== it)
      mapDirty = true
      if (it.mimic) {
        const mm = makeMon('mimic', it.x, it.y, run.depth)
        mm.awake = true
        mm.flash = 0.16
        mons.push(mm)
        dirty = true
        buzz('strong', 'combat')
        say("IT'S A MIMIC!", RED, 1.8)
        return turnPassed()
      }
      buzz('mid')
      chestPending = true
      return turnPassed()
    } else if (it && it.k === 'shrine') {
      showShrine(it)
      return
    } else if (it && it.k === 'merchant') {
      showMerchant(it)
      return
    }
  }
  if (solid(target) || solidItem(it)) {
    bump(dx, dy)
    return
  }
  P.x = nx
  P.y = ny
  run.steps++
  takeTurn()
  startAnim({ kind: 'step', dur: STEP_TIME, x0: nx - dx, y0: ny - dy, dx, dy, mon: true, arrive: true })
}

function turnPassed() {
  takeTurn()
  startAnim({ kind: 'wait', dur: WAIT_TIME, mon: true })
}

function bump(dx, dy) {
  buzz('light')
  startAnim({ kind: 'bump', dur: BUMP_TIME, dx: dx * 0.6, dy: dy * 0.6 })
}

function arrive() {
  const it = itemAt(P.x, P.y)
  if (!it) return
  if (it.k === 'key') {
    run.key = true
    say('You found the key!', GOLD)
    buzz('mid')
  } else if (it.k === 'gold') {
    run.gold += it.n
    floater('+' + it.n + ' gold', GOLD)
  } else if (it.k === 'potion') {
    run.potions++
    say('Healing potion', RED, 1.2)
  } else if (it.k === 'oil') {
    if (run.torch >= run.torchMax) {
      say('Your torch is full - the oil stays here', DIM, 1.2)
      return
    }
    const before = run.torch
    run.torch = Math.min(run.torchMax, run.torch + 50)
    say('Oil: torch +' + (run.torch - before), ORANGE, 1.2)
    updateLight()
  } else if (it.k === 'exit') {
    floorCleared()
    return
  } else return
  items = items.filter((o) => o !== it)
  mapDirty = true
  dirty = true
  updateHud()
}

function updateAnim(dt) {
  anim.t += dt
  const k = ease(anim.t / anim.dur)
  if (anim.kind === 'turn') {
    cam.a = anim.a0 + (anim.a1 - anim.a0) * k
  } else if (anim.kind === 'step') {
    cam.x = anim.x0 + 0.5 + anim.dx * k
    cam.y = anim.y0 + 0.5 + anim.dy * k
  } else if (anim.kind === 'bump') {
    const b = Math.sin(Math.PI * clamp(anim.t / anim.dur, 0, 1)) * 0.22
    cam.x = P.x + 0.5 + anim.dx * b
    cam.y = P.y + 0.5 + anim.dy * b
  }
  dirty = true
  if (anim.t < anim.dur) return
  const a = anim
  anim = null
  cam.x = P.x + 0.5
  cam.y = P.y + 0.5
  cam.a = P.face * (Math.PI / 2)
  for (let i = 0; i < mons.length; i++) {
    mons[i].fx = mons[i].x
    mons[i].fy = mons[i].y
  }
  dirty = true
  updateMarker()
  if (a.arrive && !run.dead) {
    arrive()
    if (screen !== 'play') return
  }
  nextStep()
}

// ---------- shrines & wandering merchant ----------
function consumeItem(it) {
  items = items.filter((o) => o !== it)
  mapDirty = true
  dirty = true
}

function showShrine(it) {
  const kind = it.kind || 'blood'
  let title = 'BLOOD ALTAR'
  let color = RED
  let sub = 'Carved runes pulse with crimson light.'
  let offerLabel = 'OFFER 6 HP'
  let offerDesc = 'Gain +2 attack damage'
  let canOffer = run.hp > 6
  let doOffer = () => {
    if (run.hp <= 6) {
      say('Not enough HP', RED, 1.2)
      resume()
      return
    }
    run.hp -= 6
    run.atk += 2
    consumeItem(it)
    buzz('mid')
    setScreen('play')
    updateHud()
    say('Blood pact: +2 Attack!', RED, 1.8)
    saveRun()
  }

  if (kind === 'flame') {
    title = 'FLAME SHRINE'
    color = ORANGE
    sub = 'An eternal brazier warms the stone.'
    offerLabel = 'OFFER 20 GOLD'
    offerDesc = '+50 max torch & full refill'
    canOffer = run.gold >= 20
    doOffer = () => {
      if (run.gold < 20) {
        say('Need 20 gold', DIM, 1.2)
        resume()
        return
      }
      run.gold -= 20
      run.torchMax += 50
      run.torch = run.torchMax
      consumeItem(it)
      buzz('mid')
      setScreen('play')
      updateLight()
      updateHud()
      say('Torch blessed: +50 max fuel!', ORANGE, 1.8)
      saveRun()
    }
  } else if (kind === 'fortune') {
    title = 'FORTUNE SHRINE'
    color = PURPLE
    sub = 'Gold glints inside a mystic bowl.'
    offerLabel = 'OFFER 15 GOLD'
    offerDesc = 'Choose a random boon'
    canOffer = run.gold >= 15
    doOffer = () => {
      if (run.gold < 15) {
        say('Need 15 gold', DIM, 1.2)
        resume()
        return
      }
      run.gold -= 15
      consumeItem(it)
      buzz('mid')
      updateHud()
      showBoons(true)
    }
  }

  showOverlay('shrine', {
    title,
    titleY: 36,
    color,
    panel: [30, 14, W - 60, 390],
    sub: sub + '\nHP ' + run.hp + '/' + run.maxHp + '  ·  ' + run.gold + ' gold',
    subColor: DIM,
    subBox: [44, 88, W - 88, 54],
    buttons: [
      { label: offerLabel, desc: canOffer ? offerDesc : 'Cannot afford right now', hi: canOffer, fn: doOffer },
      { label: 'LEAVE', fn: resume }
    ],
    btnY: 168,
    btnH: 64,
    gap: 78,
    btnW: 260,
    foot: 'Tap outside to leave',
    footY: 368,
    back: resume,
    outsideFn: resume
  })
}

function showMerchant(it) {
  const potCost = 12 + run.depth * 2
  const oilCost = 10 + run.depth * 2
  const upgCost = 24 + run.depth * 4

  const buyPot = () => {
    if (!it.pot || run.gold < potCost) return
    run.gold -= potCost
    run.potions++
    it.pot = false
    buzz('light')
    updateHud()
    saveRun()
    showMerchant(it)
  }
  const buyOil = () => {
    if (!it.oil || run.gold < oilCost) return
    run.gold -= oilCost
    run.torch = Math.min(run.torchMax, run.torch + 60)
    it.oil = false
    buzz('light')
    updateLight()
    updateHud()
    saveRun()
    showMerchant(it)
  }
  const buyUpg = () => {
    if (!it.upg || run.gold < upgCost) return
    run.gold -= upgCost
    run.atk++
    it.upg = false
    buzz('mid')
    updateHud()
    saveRun()
    showMerchant(it)
  }

  const btns = [
    {
      label: it.pot ? 'POTION  (' + potCost + 'g)' : 'POTION  [SOLD]',
      desc: it.pot ? '+1 healing potion' : 'Out of stock',
      hi: it.pot && run.gold >= potCost,
      fn: buyPot
    },
    {
      label: it.oil ? 'OIL FLASK  (' + oilCost + 'g)' : 'OIL FLASK  [SOLD]',
      desc: it.oil ? 'Refill +60 torch fuel' : 'Out of stock',
      hi: it.oil && run.gold >= oilCost,
      fn: buyOil
    },
    {
      label: it.upg ? 'WHETSTONE  (' + upgCost + 'g)' : 'WHETSTONE  [SOLD]',
      desc: it.upg ? 'Permanent +1 attack' : 'Out of stock',
      hi: it.upg && run.gold >= upgCost,
      fn: buyUpg
    },
    { label: 'LEAVE', fn: resume, h: 42 }
  ]

  showOverlay('merchant', {
    title: 'MERCHANT',
    titleY: 28,
    color: GREEN,
    panel: [30, 8, W - 60, 420],
    sub: 'You have ' + run.gold + ' gold  ·  ATK ' + run.atk + '  ·  POT x' + run.potions,
    subColor: GOLD,
    subBox: [44, 72, W - 88, 28],
    buttons: btns,
    btnY: 108,
    btnH: 58,
    gap: 66,
    btnW: 266,
    foot: 'Tap outside to leave',
    footY: 398,
    back: resume,
    outsideFn: resume
  })
}

// ---------- between floors ----------
function floorCleared() {
  pending = []
  queued = null
  chestPending = false
  run.depth++
  buzz('mid')
  showBoons(false)
}

function rollBoons() {
  const okList = BOONS.filter((b) => b.ok(run))
  const out = []
  while (out.length < 3 && okList.length) out.push(okList.splice(Math.floor(Math.random() * okList.length), 1)[0])
  return out
}

function showBoons(fromChest) {
  boonFromChest = fromChest
  run.rerolls = 0
  boonChoices = rollBoons()
  showBoonOverlay()
}

function rerollCost() {
  return Math.min(80, 10 * Math.pow(2, run.rerolls || 0))
}

function showBoonOverlay() {
  const title = boonFromChest ? 'TREASURE!' : 'FLOOR ' + (run.depth - 1) + ' CLEARED'
  const btns = boonChoices.map((b) => ({ label: b.name, desc: b.desc, fn: () => pickBoon(b) }))
  const cost = rerollCost()
  const canReroll = run.gold >= cost
  const foot = canReroll ? 'Reroll for ' + cost + ' gold  (' + run.gold + ')' : run.gold + ' gold'
  showOverlay('boon', {
    title,
    color: boonFromChest ? GOLD : CYAN,
    sub: 'Choose a boon  ·  HP ' + run.hp + '/' + run.maxHp,
    subBox: [40, 70, W - 80, 30],
    buttons: btns,
    btnY: 112,
    btnH: 64,
    gap: 74,
    foot,
    footFn: canReroll ? rerollBoons : null
  })
}

function rerollBoons() {
  const cost = rerollCost()
  if (run.gold < cost) return
  run.gold -= cost
  run.rerolls++
  boonChoices = rollBoons()
  showBoonOverlay()
}

function pickBoon(b) {
  b.apply(run)
  if (boonFromChest) {
    boonFromChest = false
    setScreen('play')
    updateLight()
    updateHud()
    say(b.name + '!', GOLD, 1.4)
    saveRun()
  } else {
    enterFloor()
  }
}

function die() {
  const depth = run.depth
  chestPending = false
  recordBest()
  saveMeta()
  saveRun()
  buzz('strong', 'combat')
  const wasDaily = run.daily
  showOverlay('dead', {
    title: 'YOU DIED',
    color: RED,
    sub: 'Floor ' + depth + '  ·  ' + run.kills + ' kills\n' + run.steps + ' steps  ·  ' + run.gold + ' gold  ·  best ' + meta.best,
    subBox: [40, 92, W - 80, 70],
    buttons: [
      { label: wasDaily ? 'DAILY AGAIN' : 'NEW RUN', fn: () => newRun(wasDaily), hi: true },
      { label: 'MENU', fn: showMenu }
    ],
    btnY: 200,
    btnH: 52,
    gap: 64
  })
}

// ---------- overlays ----------
function showOverlay(name, o) {
  screen = name
  phase = 'idle'
  hideRings()
  setVisible(ui.hint, false)
  const ov = ui.ov
  overlayBack = o.back || null
  overlayOutside = o.outsideFn || null
  overlayPanel = o.panel || null
  setVisible(ov.cover, !o.panel)
  ;[ov.panelEdge, ov.panelFill, ov.panelLine].forEach((x) => setVisible(x, !!o.panel))
  if (o.panel) {
    const p = o.panel
    setMore(ov.panelEdge, { x: p[0], y: p[1], w: p[2], h: p[3], radius: 22, color: EDGE })
    setMore(ov.panelFill, { x: p[0] + 3, y: p[1] + 3, w: p[2] - 6, h: p[3] - 6, radius: 19, color: 0x0e0c09 })
    setMore(ov.panelLine, { x: p[0] + 8, y: p[1] + 8, w: p[2] - 16, h: p[3] - 16, radius: 15, line_width: 1, color: 0x3a3022 })
  }
  const ty = o.titleY || 40
  setMore(ov.title, { x: 50, y: ty, w: W - 100, h: 40 })
  setText(ov.title, o.title)
  setColor(ov.title, o.color || GOLD)
  setVisible(ov.title, true)
  ui.decoOn = !!o.deco
  ov.deco.forEach((x) => setVisible(x, !!o.deco))
  if (o.deco) {
    const dx = o.decoDX || 118
    placeTorch(ov.torchL, Math.round(W / 2 - dx), ty + 6)
    placeTorch(ov.torchR, Math.round(W / 2 + dx), ty + 6)
    setMore(ov.rule, { x: Math.round(W / 2 - 90), y: ty + 42, w: 180, h: 2, radius: 1, color: EDGE })
    setMore(ov.gem, { x: Math.round(W / 2 - 4), y: ty + 39, w: 8, h: 8, radius: 2, color: GOLD })
  }
  const sb = o.subBox || [40, 84, W - 80, 60]
  setMore(ov.sub, { x: sb[0], y: sb[1], w: sb[2], h: sb[3] })
  setText(ov.sub, o.sub || '')
  setColor(ov.sub, o.subColor || WHITE)
  setVisible(ov.sub, !!o.sub)
  overlayActions = []
  ov.btns.forEach((b, i) => {
    const d = o.buttons[i]
    const on = !!d
    ;[b.edge, b.fill, b.label, b.desc, b.rlabel, b.pillEdge, b.pill, b.pillText].forEach((x) => setVisible(x, on))
    if (!on) return
    const bw = d.w || o.btnW || 290
    const x = Math.round(W / 2 - bw / 2)
    const y = d.y !== undefined ? d.y : o.btnY + i * o.gap
    const h = d.h || o.btnH
    setMore(b.edge, { x, y, w: bw, h, radius: 14, color: d.hi ? GOLD : EDGE })
    setMore(b.fill, { x: x + 2, y: y + 2, w: bw - 4, h: h - 4, radius: 12, color: d.hi ? PANEL_ON : PANEL })
    const row = d.value !== undefined
    setVisible(b.label, !row)
    setVisible(b.rlabel, row)
    ;[b.pillEdge, b.pill, b.pillText].forEach((x) => setVisible(x, row))
    if (row) {
      const pw = 96
      const ph = h - 10
      const px = x + bw - pw - 7
      const py = y + 5
      setMore(b.rlabel, { x: x + 16, y, w: bw - pw - 28, h })
      setText(b.rlabel, d.label)
      setColor(b.rlabel, d.dim ? 0x5a5246 : WHITE)
      const lit = d.on && !d.dim
      setMore(b.pillEdge, { x: px, y: py, w: pw, h: ph, radius: ph / 2, color: lit ? GOLD : 0x3a3022 })
      setMore(b.pill, { x: px + 2, y: py + 2, w: pw - 4, h: ph - 4, radius: ph / 2 - 2, color: lit ? 0x4a3a12 : 0x15120e })
      setMore(b.pillText, { x: px, y: py, w: pw, h: ph })
      setText(b.pillText, d.value)
      setColor(b.pillText, lit ? GOLD : d.dim ? 0x5a5246 : DIM)
      setVisible(b.desc, false)
    } else if (d.desc) {
      setMore(b.label, { x: x + 8, y: y + 5, w: bw - 16, h: 26 })
      setMore(b.desc, { x: x + 8, y: y + 30, w: bw - 16, h: 24 })
      setText(b.desc, d.desc)
      setVisible(b.desc, true)
    } else {
      setMore(b.label, { x: x + 8, y, w: bw - 16, h })
      setVisible(b.desc, false)
    }
    setText(b.label, d.label)
    setColor(b.label, d.hi ? GOLD : WHITE)
    overlayActions.push({ box: [x, y, bw, h], fn: d.fn })
  })
  const fy = o.footY || ui.footY
  setMore(ov.foot, { x: Math.round(W / 2 - 130), y: fy - 6, w: 260, h: 30 })
  setText(ov.foot, o.foot || '')
  setVisible(ov.foot, !!o.foot)
  if (o.foot && o.footFn) overlayActions.push({ box: [W / 2 - 130, fy - 6, 260, 40], fn: o.footFn })
}

function placeTorch(t, cx, y) {
  setMore(t.cup, { x: cx - 7, y: y + 18, w: 14, h: 6, radius: 2, color: 0x5e646c })
  setMore(t.stem, { x: cx - 2, y: y + 22, w: 4, h: 12, radius: 1, color: 0x5e646c })
  setMore(t.flame, { x: cx - 7, y, w: 14, h: 20, radius: 7, color: ORANGE })
  setMore(t.core, { x: cx - 3, y: y + 8, w: 6, h: 10, radius: 3, color: GOLD })
  t.cx = cx
  t.y = y
}

function flickerTorches() {
  const ov = ui.ov
  ;[ov.torchL, ov.torchR].forEach((t) => {
    const k = Math.random()
    const fh = 18 + Math.round(k * 4)
    setMore(t.flame, { x: t.cx - 7, y: t.y + 20 - fh, w: 14, h: fh, radius: 7, color: k > 0.7 ? 0xffb85a : ORANGE })
    setMore(t.core, { x: t.cx - 3, y: t.y + 10 - Math.round(k * 2), w: 6, h: 9 + Math.round(k * 2), radius: 3, color: k > 0.5 ? 0xfff0a0 : GOLD })
  })
}

function hideOverlay() {
  const ov = ui.ov
  ;[ov.cover, ov.title, ov.sub, ov.foot, ov.panelEdge, ov.panelFill, ov.panelLine].forEach((x) => setVisible(x, false))
  ov.deco.forEach((x) => setVisible(x, false))
  ov.btns.forEach((b) => [b.edge, b.fill, b.label, b.desc, b.rlabel, b.pillEdge, b.pill, b.pillText].forEach((x) => setVisible(x, false)))
  overlayActions = []
  overlayBack = null
  overlayOutside = null
  overlayPanel = null
  ui.decoOn = false
}

function setScreen(name) {
  if (name === 'play') {
    hideOverlay()
    screen = 'play'
    phase = 'idle'
    dirty = true
    updateMarker()
  }
}

function showMenu() {
  run = null
  const today = dayKey()
  const dailyBest = meta.daily.day === today ? meta.daily.best : 0
  const btns = []
  if (hasSavedRun()) btns.push({ label: 'CONTINUE', fn: () => loadRun() || showMenu(), hi: true })
  btns.push({ label: 'NEW RUN', fn: () => confirmNewRun(false), hi: btns.length === 0 })
  btns.push({ label: 'DAILY DUNGEON', fn: () => confirmNewRun(true) })
  btns.push({ label: 'RECORDS', fn: showRecords })
  btns.push({ label: 'HOW TO PLAY', fn: () => showHowto(0, showMenu) })
  btns.push({ label: 'SETTINGS', fn: () => showSettings(showMenu) })
  const six = btns.length === 6
  showOverlay('menu', {
    title: 'DEPTH CRAWL',
    titleY: six ? 26 : 34,
    color: GOLD,
    deco: true,
    decoDX: 128,
    sub: 'Best: floor ' + meta.best + (dailyBest ? '   ·   Today: floor ' + dailyBest : ''),
    subColor: DIM,
    subBox: [40, six ? 76 : 86, W - 80, 24],
    buttons: btns,
    btnY: six ? 106 : 120,
    btnH: six ? 44 : 48,
    gap: six ? 50 : 56
  })
}

function showRecords() {
  const today = dayKey()
  const dailyBest = meta.daily.day === today ? meta.daily.best : 0
  const lines = [
    'Best Floor:  ' + meta.best + (dailyBest ? '   (Today: ' + dailyBest + ')' : ''),
    'Best Gold:  ' + meta.bestGold,
    'Total Runs:  ' + meta.runs,
    'Monsters Slain:  ' + meta.totalKills,
    'Wardens Slain:  ' + meta.wardensSlain,
    'Mimics Slain:  ' + meta.mimicsSlain,
    'Walking Torch Fuel:  +' + meta.totalStepsFuel
  ].join('\n')
  showOverlay('records', {
    title: 'RECORDS',
    titleY: 30,
    color: GOLD,
    deco: true,
    decoDX: 108,
    sub: lines,
    subColor: WHITE,
    subBox: [40, 88, W - 80, 260],
    buttons: [{ label: 'BACK', fn: showMenu, hi: true, w: 180, h: 44, y: 366 }],
    btnY: 366,
    btnH: 44,
    gap: 0,
    back: showMenu
  })
}

function confirmNewRun(daily) {
  if (!hasSavedRun()) {
    newRun(daily)
    return
  }
  showOverlay('confirm', {
    title: daily ? 'DAILY DUNGEON' : 'NEW RUN',
    color: GOLD,
    sub: 'Your saved run will be lost.\nStart over anyway?',
    subBox: [40, 96, W - 80, 90],
    buttons: [
      { label: 'START OVER', fn: () => newRun(daily), hi: true },
      { label: 'CANCEL', fn: showMenu }
    ],
    btnY: 214,
    btnH: 50,
    gap: 62,
    back: showMenu
  })
}

function resetProgress() {
  clearSavedRun()
  try {
    storage.removeItem('meta')
  } catch (e) {
    // nothing stored
  }
  meta = defaultMeta()
  run = null
  colW = COL_WIDTHS[meta.col]
  saveMeta()
  showMenu()
}

function showHowto(page, back) {
  howPage = page
  const last = page === HOWTO.length - 1
  showOverlay('howto', {
    title: HOWTO[page][0],
    color: GOLD,
    sub: HOWTO[page][1],
    subBox: [44, 78, W - 88, 280],
    buttons: [{ label: last ? 'BACK' : 'NEXT  ' + (page + 1) + '/' + HOWTO.length, fn: () => (last ? back() : showHowto(page + 1, back)), hi: true }],
    btnY: 368,
    btnH: 44,
    gap: 0,
    btnW: 200,
    back: () => (page > 0 ? showHowto(page - 1, back) : back())
  })
}

function resume() {
  setScreen('play')
}

function mendCost() {
  return 10 + run.depth * 6
}

function mend() {
  if (!run || run.hp >= run.maxHp) return
  const cost = mendCost()
  if (run.gold < cost) return
  run.gold -= cost
  const heal = Math.max(6, Math.round(run.maxHp * 0.3))
  run.hp = Math.min(run.maxHp, run.hp + heal)
  buzz('light')
  updateHud()
  showPause()
}

function showPause() {
  recordBest()
  saveRun()
  const panel = [30, 6, W - 60, 424]
  const canMend = run.hp < run.maxHp && run.gold >= mendCost()
  const foot = canMend ? 'MEND  ' + mendCost() + ' gold  ·  tap outside to resume' : run.daily ? 'Daily dungeon  ·  run saved' : 'Run saved  ·  tap outside to resume'
  showOverlay('pause', {
    title: 'PAUSED',
    titleY: 34,
    color: GOLD,
    deco: true,
    decoDX: 100,
    panel,
    sub: 'Floor ' + run.depth + '  ·  ' + run.kills + ' kills  ·  ' + run.gold + ' gold\nAttack ' + run.atk + '  ·  Armor ' + run.armor + '  ·  Potions ' + run.potions,
    subColor: DIM,
    subBox: [50, 88, W - 100, 44],
    buttons: [
      { label: 'RESUME', fn: resume, hi: true },
      { label: 'SETTINGS', fn: () => showSettings(showPause) },
      { label: 'HOW TO PLAY', fn: () => showHowto(0, showPause) },
      { label: 'SAVE & QUIT', fn: showMenu }
    ],
    btnY: 146,
    btnH: 44,
    gap: 50,
    btnW: 250,
    foot,
    footFn: canMend ? mend : null,
    footY: 400,
    back: resume,
    outsideFn: resume
  })
}

// ---------- settings ----------
function showReset(back) {
  showOverlay('reset', {
    title: 'RESET PROGRESS',
    color: RED,
    sub: 'Best floor, records and settings\nwill be erased.\nYour saved run is deleted too.',
    subBox: [40, 96, W - 80, 96],
    buttons: [
      { label: 'ERASE EVERYTHING', fn: resetProgress, hi: true },
      { label: 'CANCEL', fn: () => showSettings(back) }
    ],
    btnY: 216,
    btnH: 50,
    gap: 62,
    back: () => showSettings(back)
  })
}

function showSettings(back) {
  const v = meta.vib
  const onOff = (b) => (b ? 'ON' : 'OFF')
  const off = !v.on
  const change = (fn, test) => () => {
    fn()
    saveMeta()
    if (test) test()
    showSettings(back)
  }
  const fromPause = back === showPause
  showOverlay('settings', {
    title: 'SETTINGS',
    titleY: 22,
    color: GOLD,
    deco: true,
    decoDX: 108,
    panel: fromPause ? [30, 6, W - 60, 424] : null,
    subBox: [40, 62, W - 80, 8],
    buttons: [
      { label: 'VIBRATION', value: onOff(v.on), on: v.on, fn: change(() => (v.on = !v.on), () => buzz('mid', 'test')) },
      { label: 'STRENGTH', value: POWER_NAMES[v.power], on: true, dim: off, fn: change(() => (v.power = (v.power + 1) % 3), () => buzz('mid', 'test')) },
      { label: 'COMBAT', value: onOff(v.combat), on: v.combat, dim: off, fn: change(() => (v.combat = !v.combat), () => v.combat && buzz('strong', 'combat')) },
      { label: 'HEARTBEAT', value: onOff(v.beat), on: v.beat, dim: off, fn: change(() => (v.beat = !v.beat), () => v.beat && heartbeat()) },
      { label: 'PICKUPS', value: onOff(v.events), on: v.events, dim: off, fn: change(() => (v.events = !v.events), () => v.events && buzz('mid', 'event')) },
      { label: 'DETAIL', value: colW + ' px', on: true, fn: change(() => { meta.col = (meta.col + 1) % COL_WIDTHS.length; colW = COL_WIDTHS[meta.col]; dirty = true }) },
      { label: 'IDLE HQ', value: onOff(meta.idleHQ), on: meta.idleHQ, fn: change(() => { meta.idleHQ = !meta.idleHQ; dirty = true }) },
      { label: 'RESET PROGRESS', fn: () => showReset(back) },
      { label: 'BACK', fn: back, hi: true, w: 150, h: 36, y: 376 }
    ],
    btnY: 70,
    btnH: 34,
    gap: 37,
    btnW: 290,
    back,
    outsideFn: fromPause ? back : null
  })
}

// ---------- input ----------
function onSwipe(dir) {
  const t = now()
  if (lastGesture.dir === dir && t - lastGesture.t < 250) return
  lastGesture = { t, dir }
  if (screen !== 'play') return
  if (phase === 'ring') {
    resolveRing(true)
    return
  }
  if (dir === 'up') act('forward')
  else if (dir === 'down') act('back')
  else act(dir)
}

function onTap(x, y) {
  if (screen !== 'play') {
    for (let i = 0; i < overlayActions.length; i++) {
      if (inBox(x, y, overlayActions[i].box)) {
        overlayActions[i].fn()
        return
      }
    }
    if (overlayOutside && overlayPanel && !inBox(x, y, overlayPanel)) overlayOutside()
    return
  }
  if (y < VY) {
    if (phase === 'idle') showPause()
    return
  }
  if (y >= VY + VH) {
    if (inBox(x, y, ui.potBox)) act('potion')
    else if (inBox(x, y, ui.mapBox)) act('turn180')
    return
  }
  if (x < W * 0.3) act('left')
  else if (x > W * 0.7) act('right')
  else if (y < VY + VH / 2) act('forward')
  else act('back')
}

function handleTouch(kind, e) {
  try {
    if (!e || typeof e.x !== 'number' || typeof e.y !== 'number') return
    if (kind === 'down') {
      if (screen === 'play' && phase === 'ring') {
        resolveRing(true)
        touch = null
        return
      }
      touch = { x: e.x, y: e.y }
      return
    }
    if (!touch) return
    const dx = e.x - touch.x
    const dy = e.y - touch.y
    const t = touch
    touch = null
    if (Math.hypot(dx, dy) >= SWIPE_MIN) {
      if (screen === 'play') onSwipe(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up')
    } else onTap(t.x, t.y)
  } catch (err) {
    showError('touch', err)
  }
}

function onGesture4(ev) {
  const dir = ev === GESTURE_RIGHT ? 'right' : ev === GESTURE_LEFT ? 'left' : ev === GESTURE_UP ? 'up' : ev === GESTURE_DOWN ? 'down' : ''
  if (!dir) return false
  if (screen !== 'play') {
    if (screen === 'menu' || screen === 'dead') return false
    if (dir === 'right' && overlayBack) overlayBack()
    return true
  }
  onSwipe(dir)
  return true
}

// ---------- building the screen ----------
function buildScreen() {
  mkRect(0, 0, W, H, BG, 0)

  const bands = 9
  ui.ceil = []
  ui.floor = []
  for (let i = 0; i < bands; i++) {
    const y0 = Math.round((HOR * i) / bands)
    const y1 = Math.round((HOR * (i + 1)) / bands)
    ui.ceil.push(mkRect(0, VY + y0, W, y1 - y0, 0x000000, 0))
  }
  const floorH = VH - HOR
  for (let i = 0; i < bands; i++) {
    const y0 = Math.round((floorH * i) / bands)
    const y1 = Math.round((floorH * (i + 1)) / bands)
    ui.floor.push(mkRect(0, VY + HOR + y0, W, y1 - y0, 0x000000, 0))
  }

  cv = createWidget(widget.CANVAS, { x: 0, y: VY, w: W, h: VH })

  ui.flash = [mkRect(0, VY, W, 6, RED, 0), mkRect(0, VY + VH - 6, W, 6, RED, 0), mkRect(0, VY, 6, VH, RED, 0), mkRect(W - 6, VY, 6, VH, RED, 0)]
  ui.flash.forEach((o) => setVisible(o, false))

  const bw = 98
  ui.hpBox = [Math.round(W / 2 - bw - 22), 12, bw, 14]
  ui.torchBox = [Math.round(W / 2 + 22), 12, bw, 14]
  mkRect(Math.round(W / 2 - 15), 5, 30, 28, EDGE, 9)
  mkRect(Math.round(W / 2 - 13), 7, 26, 24, PANEL_ON, 7)
  mkRect(Math.round(W / 2 - 6), 13, 4, 12, GOLD, 1)
  mkRect(Math.round(W / 2 + 2), 13, 4, 12, GOLD, 1)
  mkRect(ui.hpBox[0], ui.hpBox[1], bw, 14, BAR_BACK, 7)
  mkRect(ui.torchBox[0], ui.torchBox[1], bw, 14, BAR_BACK, 7)
  ui.hp = mkRect(ui.hpBox[0], ui.hpBox[1], bw, 14, GREEN, 7)
  ui.torch = mkRect(ui.torchBox[0], ui.torchBox[1], bw, 14, ORANGE, 7)
  ui.hpText = mkText(ui.hpBox[0], 9, bw, 20, 13, WHITE)
  ui.torchText = mkText(ui.torchBox[0], 9, bw, 20, 13, WHITE)
  ui.info = mkText(W / 2 - 140, 30, 280, 22, 15, DIM)

  const mapW = MW * MAP_CELL
  const mapH = MH * MAP_CELL
  mapX0 = Math.round(W / 2 - mapW / 2)
  mapY0 = VY + VH + 8
  ui.mapBox = [mapX0 - 6, mapY0 - 6, mapW + 12, mapH + 12]
  mkRect(mapX0 - 3, mapY0 - 3, mapW + 6, mapH + 6, 0x0c0a08, 4)
  mapCv = createWidget(widget.CANVAS, { x: mapX0, y: mapY0, w: mapW, h: mapH })
  ui.me = mkRect(0, 0, MAP_CELL, MAP_CELL, RED, 1)
  ui.pip = mkRect(0, 0, 2, 2, WHITE, 0)

  ui.potBox = [mapX0 - 98, mapY0 + 4, 88, 44]
  ui.potBtn = mkRect(ui.potBox[0], ui.potBox[1], ui.potBox[2], ui.potBox[3], PANEL, 12)
  ui.potText = mkText(ui.potBox[0], ui.potBox[1], ui.potBox[2], ui.potBox[3], 14, WHITE)
  ui.keyBtn = mkRect(mapX0 + mapW + 10, mapY0 + 4, 88, 44, PANEL, 12)
  ui.keyText = mkText(mapX0 + mapW + 10, mapY0 + 4, 88, 44, 14, DIM)

  ui.foe = mkText(40, VY + 6, W - 80, 24, 16, WHITE)
  setVisible(ui.foe, false)
  ui.msg = mkText(20, VY + 32, W - 40, 28, 18, WHITE)
  setVisible(ui.msg, false)
  ui.float = mkText(W / 2 - 100, VY + HOR - 90, 200, 34, 26, WHITE)
  setVisible(ui.float, false)
  ui.hint = mkText(40, VY + VH - 70, W - 80, 60, 15, WHITE, true)
  setText(ui.hint, 'Swipe up to walk, left/right to turn.\nTap minimap to spin 180° · II to pause.')
  setVisible(ui.hint, false)

  ui.ringT = mkStroke(0, 0, 10, 10, GOLD, 5, 4)
  ui.ringM = mkStroke(0, 0, 10, 10, GOLD, 5, 4)
  hideRings()

  ui.footY = 412
  const mkTorch = () => ({ cup: mkRect(0, 0, 4, 4, 0x5e646c, 2), stem: mkRect(0, 0, 4, 4, 0x5e646c, 1), flame: mkRect(0, 0, 4, 4, ORANGE, 2), core: mkRect(0, 0, 4, 4, GOLD, 2) })
  ui.ov = {
    cover: mkRect(0, 0, W, H, BG, 0),
    panelEdge: mkRect(0, 0, 10, 10, EDGE, 22),
    panelFill: mkRect(0, 0, 10, 10, PANEL, 19),
    panelLine: mkStroke(0, 0, 10, 10, 0x3a3022, 15, 1),
    torchL: mkTorch(),
    torchR: mkTorch(),
    rule: mkRect(0, 0, 10, 2, EDGE, 1),
    gem: mkRect(0, 0, 8, 8, GOLD, 2),
    title: mkText(30, 40, W - 60, 40, 28, GOLD),
    sub: mkText(40, 84, W - 80, 30, 16, WHITE, true),
    btns: [0, 1, 2, 3, 4, 5, 6, 7, 8].map(() => ({
      edge: mkRect(0, 0, 10, 10, EDGE, 14),
      fill: mkRect(0, 0, 10, 10, PANEL, 12),
      label: mkText(0, 0, 10, 10, 20, WHITE),
      desc: mkText(0, 0, 10, 10, 14, DIM),
      rlabel: mkText(0, 0, 10, 10, 18, WHITE, false, align.LEFT),
      pillEdge: mkRect(0, 0, 10, 10, GOLD, 5),
      pill: mkRect(0, 0, 10, 10, PANEL, 4),
      pillText: mkText(0, 0, 10, 10, 15, GOLD)
    })),
    foot: mkText(W / 2 - 130, ui.footY - 6, 260, 30, 14, DIM)
  }
  const t = ui.ov
  t.deco = [t.torchL.cup, t.torchL.stem, t.torchL.flame, t.torchL.core, t.torchR.cup, t.torchR.stem, t.torchR.flame, t.torchR.core, t.rule, t.gem]
  hideOverlay()

  ui.touch = createWidget(widget.TEXT, { x: 0, y: 0, w: W, h: H, text: '', text_size: 10, color: BG })
  ui.touch.addEventListener(event.CLICK_DOWN, (e) => handleTouch('down', e))
  ui.touch.addEventListener(event.CLICK_UP, (e) => handleTouch('up', e))
}

// ---------- loop ----------
function scheduleTick() {
  if (!running) return
  timer = setTimeout(() => {
    tick()
    scheduleTick()
  }, TICK_MS)
}

function tick() {
  try {
    const t = now()
    const dt = clamp((t - lastTick) / 1000, 0, 0.1)
    lastTick = t
    if (screen === 'play' && run) {
      if (anim) updateAnim(dt)
      if (ring) updateRing(dt)
      for (let i = 0; i < mons.length; i++) {
        if (mons[i].flash > 0) {
          mons[i].flash -= dt
          dirty = true
        }
      }
      if (dirty && screen === 'play') {
        dirty = false
        if (render({ cv, W, VH, HOR, cam, map, seen, items, mons, fogC, colW, anim, depth: run.depth, spikesUp: spikesUp(), idleHQ: meta.idleHQ })) {
          mapDirty = true
        }
      }
      if (mapDirty) {
        mapDirty = false
        drawAutomap(mapCv, map, seen, items)
      }
    }
    if ((screen === 'play' || screen === 'pause') && run && !run.dead && t - lastStepPoll > 20000) pollSteps()
    if (ui.decoOn && t - lastFlicker > 140) {
      lastFlicker = t
      flickerTorches()
    }
    if (ui.msg.v && t > msgUntil) setVisible(ui.msg, false)
    if (ui.float.v && t > floatUntil) setVisible(ui.float, false)
    if (ui.flash[0].v && t > flashUntil) ui.flash.forEach((o) => setVisible(o, false))
  } catch (e) {
    showError('tick', e)
  }
}

function showError(where, e) {
  console.log('DEPTH CRAWL error in ' + where + ' (' + step + '): ' + e)
  try {
    const msg = 'Error in ' + where + ' (' + step + '):\n' + e
    createWidget(widget.TEXT, { x: 15, y: 40, w: (W || 390) - 30, h: 380, text: msg, text_size: 18, color: RED, text_style: text_style.WRAP })
  } catch (err) {
    // nothing more we can do
  }
}

// ---------- page ----------
Page({
  build() {
    try {
      step = 'getDeviceInfo'
      const info = getDeviceInfo()
      W = info.width
      H = info.height
      VY = Math.round(H * 0.125)
      VH = Math.round(H * 0.645)
      HOR = Math.round(VH / 2)

      step = 'setStatusBarVisible'
      try {
        setStatusBarVisible(false)
      } catch (e) {
        console.log('DEPTH CRAWL could not hide status bar: ' + e)
      }

      step = 'setPageBrightTime'
      setPageBrightTime({ brightTime: 600000 })

      step = 'load'
      storage = new LocalStorage()
      loadMeta()
      pollSteps()

      step = 'build screen'
      buildScreen()
      showMenu()

      step = 'onGesture'
      try {
        onGesture({ callback: onGesture4 })
      } catch (e) {
        console.log('DEPTH CRAWL could not listen for swipes: ' + e)
      }

      step = 'schedule'
      lastTick = now()
      running = true
      scheduleTick()
      step = 'running'
    } catch (e) {
      showError('build', e)
    }
  },

  onDestroy() {
    running = false
    if (timer !== null) clearTimeout(timer)
    try {
      offGesture()
    } catch (e) {
      // nothing to undo
    }
    if (run && !run.dead) {
      recordBest()
      saveRun()
    }
    saveMeta()
    resetPageBrightTime()
  }
})
