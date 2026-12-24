// Wristlings — a creature-collecting, turn-based battle game for Zepp OS
// (API 4.0, built for the Amazfit Bip 6, 390 x 450).
//
// THE LOOP
//   * Walking earns TRACKS (1 per 300 steps today, plus 1 free every 2 hours, max 6).
//     Spend a track on EXPLORE to meet a wild Wristling.
//   * Battles are 1 vs 1 and turn based: pick one of 3 moves. Elements matter
//     (FIRE beats GRASS, WATER beats FIRE ...). The move buttons say STRONG / WEAK.
//   * Weaken a wild one, then CATCH it with a charm: tap when the shrinking ring
//     meets the gold ring. Lower HP + better timing = better odds.
//   * Up to 3 Wristlings fight in your party. Winning gives XP; at the right
//     level a happy Wristling evolves.
//
// YOUR BODY PLAYS TOO
//   * Steps: tracks, berries (every 800) and charms (every 1,500).
//   * Heart rate: minutes today well above your resting pulse become TRAIN XP.
//   * Sleep: a good night heals the whole team; a night of 7h or more can
//     bring a rare Dream visitor in the morning.
//   * Time: Shadow Wristlings only come out at night (20:00 - 06:00).
//
// CARE
//   * Wristlings get hungry over time (FOOD). Feed them berries; each species has
//     a favourite berry that makes it much happier (JOY). Happy = +10% power,
//     hungry = -10%. A Wristling must be happy enough to evolve.
//
// Screens are rebuilt from scratch when you move between them (one touch layer
// on top catches every tap), and only changed values are pushed to widgets.

import { createWidget, deleteWidget, widget, event, prop, align, text_style, setStatusBarVisible, getTextLayout } from '@zos/ui'
import { getDeviceInfo } from '@zos/device'
import { LocalStorage } from '@zos/storage'
import { Time, Step, HeartRate, Sleep, Weather, Calorie, Pai, Battery, Compass, Vibrator, VIBRATOR_SCENE_SHORT_LIGHT, VIBRATOR_SCENE_SHORT_STRONG, VIBRATOR_SCENE_SHORT_MIDDLE } from '@zos/sensor'
import { onGesture, offGesture, GESTURE_LEFT, GESTURE_RIGHT, GESTURE_UP, GESTURE_DOWN } from '@zos/interaction'
import { setScrollLock } from '@zos/page'
import { ART } from './uiart'
import { ELEMENTS, SHORT, STRONG, MOVES, SPECIES, BOOK, STARTERS, BERRIES, TREATS, effectiveness, elementsOf, FAV_FULL_BONUS, FAV_JOY_BONUS } from './data'

// ---------- balance ----------
const TICK_MS = 50
const TAP_FALLBACK_MS = 110 // acts on a press even when the watch never reports the finger lift
const READ_ONLY_SCREENS = { guide: 1, book: 1, boss: 1, team: 1, detail: 1 }
const STEPS_PER_TRACK = 300
const TRACK_CAP = 6
const FREE_TRACK_MIN = 120 // a free track every 2 hours, so you can play without walking
const STEPS_PER_BERRY = 800
const STEPS_PER_CHARM = 1500
const START_TRACKS = 3
const START_CHARMS = 5
const STARTER_LV = 5
const MAX_LV = 40
const PARTY_MAX = 3
const FULL_DECAY_PER_HOUR = 4 // FOOD 100 -> 0 in 25 hours
const HUNGRY_BELOW = 25
const JOY_LOSS_HUNGRY = 2 // JOY lost per hour spent hungry
const HAPPY_FROM = 70
const MOOD_EFFECT = 0.1 // happy: +10% attack and defence, hungry: -10%
const TRAIN_XP_BASE = 3 // TRAIN: active minutes give XP, capped
const TRAIN_XP_CAP_MIN = 30 // at most this many active minutes count per day
const GOOD_SLEEP_MIN = 360 // a night this long (minutes) fully heals the team
const DREAM_SLEEP_MIN = 420 // a night this long (minutes) can bring the dream visitor
const DREAM_CHANCE = 0.12 // ...this often after a qualifying night
const DREAM_PITY_NIGHTS = 10 // ...and surely after this many dry qualifying nights
const WILD_EVOLVED_LV = 13 // evolved forms show up wild once your lead is this level
const WILD_FINAL_LV = 28 // ...and fully evolved ones (the third stage) once it is this level
const WILD_EVOLVED_CHANCE = 0.18 // ...and then this often
const AI_REST_BELOW = 0.35 // wild ones that know Breather use it below this much HP
const EVOLVE_JOY = 55
const HP_REGEN_PER_MIN = 0.003 // 0.3% of max HP per minute outside battle (~5.5h for a full heal)
const DEN_REST_HEAL = 0.5 // den REST: free heal of this share of max HP
const REST_COOLDOWN_MS = 2 * 60 * 60 * 1000 // den REST: free party heal every 2 hours
const REST_ANIM_MS = 1800 // the short nap shown while resting
const REVIVE_AT = 0.25 // a worn-out one cannot fight until it is back to this share of max HP
const RESTS_PER_BATTLE = 2
const CRIT_CHANCE = 1 / 16
const CRIT_MULT = 1.5
const SUPER_MULT = 1.5 // also in data.js effectiveness()
const WEAK_MULT = 0.67
const SAME_ELEMENT_BONUS = 1.2 // a move of the creature's own element
const GUARD_TAKEN = 0.4 // a guarded hit does 40% damage
const REST_HEAL = 0.35
const FEED_HEAL = 0.2
const BERRY_DROP = 0.35 // chance of a berry after a win
const CHARM_DROP = 0.15 // chance of a charm after a win
// gold and the shop (placeholder numbers: tune by playing; steps stay the main economy)
const GOLD_CAP = 9999
const WIN_GOLD_MIN = 8 // a wild win pays this...
const WIN_GOLD_MAX = 15 // ...up to this
const BOSS_GOLD = 150 // beating the weekly boss
const RELEASE_GOLD = 5 // releasing a Wristling
const SHOP_VOLUME = 5 // the x5 chip on berry rows
const BAG_CAP = 99 // most you can hold of any bag item
const LURE_MS = 30 * 60000 // a Lure works this long
const LURE_RARE_MULT = 2 // ...and makes rare ones this much as likely
const XP_CANDY_XP = 300 // one XP Candy gives this much XP
const XP_CANDY_PER_DAY = 3 // ...at most this many a day
// catching: chance = (BASE + HP * (missing HP) + timing bonus) x the rarity's mult
const CATCH_BASE = 0.15
const CATCH_HP = 0.5
const CATCH_PERFECT = 0.3
const CATCH_GOOD = 0.15
const CATCH_MAX = 0.9 // never better than this
const CATCH_OVERLEVEL = 3
const CATCH_OVERLEVEL_PENALTY = 0.1
const SAVE_EVERY_MS = 30000 // periodic save while idle (actions save sooner, onDestroy flushes)
const SAVE_DELAY_MS = 180 // let the tapped screen paint before writing to storage
const RESET_CONFIRM_MS = 3000 // Settings > RESET: tap again within this to erase the game
// rare Wristlings
const RARE_NOON_CHANCE = 0.08 // Solarion: only between 11:00 and 14:00 (was 0.03)
const RARE_WALK_STEPS = 10000 // Boulderon: only once you walked this much today
const RARE_WALK_CHANCE = 0.3 // high: a 10,000-step day is rare enough
const RARE_MIDNIGHT_CHANCE = 0.1 // Midnyx: only from 23:00 to 01:00
const RARE_ACTIVE_MIN = 30 // Pulsarex: only after this many high-heart-rate minutes today
const RARE_ACTIVE_CHANCE = 0.08 // was 0.03
const RARE_MOON_CHANCE = 0.3 // Selenyx: only on full-moon nights
const FULL_MOON_DAYS = 1.5 // days either side of the exact full moon that still count
// step eggs: you find one on a good walking day, and it hatches as you walk
const EGG_FIND_STEPS = 6000 // a day with this many steps finds an egg
const EGG_HATCH_STEPS = 5000 // steps to walk with it before it hatches
const EGG_HATCH_LV = 5 // a hatchling's level (or half your lead's level, if that is higher)
const EGG_NEW_CHANCE = 0.75 // how often it is one you have not caught yet (while any are left)
// book rewards: [creatures caught, charms, gold berries, an egg?]
const MILESTONES = [[10, 3, 0, false], [25, 3, 1, true], [50, 5, 2, true], [75, 5, 2, true], [100, 8, 3, true]]
const BADGE_CHARMS = 3 // catching every creature of a book category gives this many charms
const BADGE_GOLD = 1 // ...and gold berries
// the weekly boss (swipe right on the den): a new one every Monday
const BOSS_MIN_LV = 8
const BOSS_STEPS_PER_LV = 4000 // it gains a level for every this many steps you walk that week
const BOSS_MAX_LV = 40
const BOSS_HP_MULT = 1.5 // it has this much more HP than a wild one of its level
const BOSS_EGG_LV = 16 // beating it at this level or higher also gives an egg
const UPCOMING_DAYS = 3 // the den mentions a seasonal event this many days before it starts
// catching: tap the moving ring when it meets the gold ring
const RING_MAX = 120
const RING_MIN = 24
const RING_TARGET = 66
const PERFECT_PX = 6
const GOOD_PX = 14
// rarity tiers: rarer ones are harder to catch and their ring shrinks faster
//   common: everyday base forms. uncommon: evolved forms, night-only and real-world ones.
//   rare: the three rare ones.
const RARITY = {
  common: { name: 'COMMON', mult: 1, ringMs: 1300 },
  uncommon: { name: 'UNCOMMON', mult: 0.8, ringMs: 1100 },
  rare: { name: 'RARE', mult: 0.55, ringMs: 950 }
}
const RARITY_COLOR = { common: 0xc8c0ff, uncommon: 0x4db8ff, rare: 0xffd84d }

// ---------- colours ----------
const BG = 0x141026
const INK = 0x0c0a1c
const WHITE = 0xffffff
const DIM = 0x8a82b8
const RED = 0xff5c5c
const GOLD = 0xffd84d
const GREEN = 0x4dd06a
const ORANGE = 0xffa03d
const PINK = 0xff7ac8
const PURPLE = 0x9b6cff
const BLUE = 0x4db8ff
const LILAC = 0xc8c0ff // soft text on dark panels

// ---------- shop: items, prices, daily stock (placeholder prices) ----------
// kind: berry (st.berries), treat (st.bag), charm (st.charms), tool (st.bag)
function treatSub(t) {
  if (t.heal) return '+' + t.full + ' food, heals ' + Math.round(t.heal * 100) + '% HP'
  if (t.xp) return '+' + t.full + ' food, +' + t.xp + ' XP'
  return '+' + t.full + ' food, +' + t.joy + ' joy'
}
// berries and treats keep their feeding numbers (full, joy, heal, xp) so the BAG can feed them
const SHOP_ITEMS = BERRIES.map((b) => Object.assign({}, b, {
  kind: 'berry', icon: 'item/berry_' + b.id + '.png',
  price: b.id === 'gold' ? 35 : 10, limit: 10, sub: '+' + b.full + ' food, +' + b.joy + ' joy'
})).concat(TREATS.map((t) => Object.assign({}, t, {
  kind: 'treat', icon: 'item/it_' + t.id + '.png',
  price: 25, limit: 10, sub: treatSub(t)
})), [
  { id: 'charm', kind: 'charm', name: 'Charm', icon: 'item/it_charm.png', price: 40, limit: 3, sub: 'one catch attempt' },
  { id: 'lure', kind: 'tool', name: 'Lure', icon: 'item/it_lure.png', price: 60, limit: 3, sub: 'rares x' + LURE_RARE_MULT + ' for ' + Math.round(LURE_MS / 60000) + ' min' },
  { id: 'xpcandy', kind: 'tool', name: 'XP Candy', icon: 'item/it_xpcandy.png', price: 80, limit: 5, sub: '+' + XP_CANDY_XP + ' XP, ' + XP_CANDY_PER_DAY + '/day' },
  { id: 'herb', kind: 'tool', name: 'Revive Herb', icon: 'item/it_herb.png', price: 120, limit: 3, sub: 'cures a worn-out one' },
  { id: 'incubator', kind: 'tool', name: 'Incubator', icon: 'item/it_incubator.png', price: 100, limit: 2, sub: 'halves egg hatch steps' }
])
const SHOP_PERMANENT = ['red', 'charm'] // always in stock beside the 4 rotating ones
const SHOP_CHEAPEST = Math.min(...SHOP_ITEMS.map((x) => x.price))
function shopItem(id) {
  for (const x of SHOP_ITEMS) if (x.id === id) return x
  return null
}
// 4 rotating items picked from the date, so the stock changes every day
function dailyStock() {
  const pool = SHOP_ITEMS.map((x) => x.id).filter((id) => SHOP_PERMANENT.indexOf(id) < 0)
  const dn = Math.floor(new Date(now()).setHours(12, 0, 0, 0) / 86400000)
  let seed = (dn * 2654435761) >>> 0
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed
  }
  for (let i = pool.length - 1; i > 0; i--) {
    const j = rnd() % (i + 1)
    const t = pool[i]
    pool[i] = pool[j]
    pool[j] = t
  }
  const out = SHOP_PERMANENT.filter((id) => !!shopItem(id))
  for (let i = 0; i < 4 && i < pool.length; i++) out.push(pool[i])
  return out
}
// gold, capped; old saves read it as 0
function addGold(n) {
  st.gold = clamp((st.gold || 0) + n, 0, GOLD_CAP)
}
// shop state (today's purchases) rolls over at midnight; seenDay drives the den badge
function syncShop() {
  if (!st.shop) st.shop = { day: 0, bought: {}, seenDay: 0 }
  if (!st.shop.bought) st.shop.bought = {}
  const day = dayKey(now())
  if (st.shop.day !== day) {
    st.shop.day = day
    st.shop.bought = {}
  }
  return st.shop
}
function shopBought(id) {
  return syncShop().bought[id] || 0
}
function shopLeft(item) {
  return Math.max(0, item.limit - shopBought(item.id))
}
// bag: treats and tools (berries stay in st.berries, charms in st.charms)
function bagCount(id) {
  return st.bag && st.bag[id] ? st.bag[id] : 0
}
function bagAdd(id, n) {
  if (!st.bag) st.bag = {}
  st.bag[id] = clamp(bagCount(id) + n, 0, BAG_CAP)
}
function bagTake(id, n) {
  if (bagCount(id) < n) return false
  st.bag[id] -= n
  if (st.bag[id] <= 0) delete st.bag[id]
  return true
}
function lureActive() {
  return (st.lureUntil || 0) > now()
}
// XP Candy daily cap
function xpCandyLeft() {
  const day = dayKey(now())
  if (!st.toolDay || st.toolDay.day !== day) return XP_CANDY_PER_DAY
  return Math.max(0, XP_CANDY_PER_DAY - (st.toolDay.xpcandy || 0))
}
function useXpCandy() {
  const day = dayKey(now())
  if (!st.toolDay || st.toolDay.day !== day) st.toolDay = { day, xpcandy: 0 }
  st.toolDay.xpcandy = (st.toolDay.xpcandy || 0) + 1
}
// the steps an egg needs to hatch (an Incubator halves it)
function eggGoal() {
  return st.egg && st.egg.inc ? Math.ceil(EGG_HATCH_STEPS / 2) : EGG_HATCH_STEPS
}

// daily and weekly goals (the purple star on the den). Targets and rewards are
// read by the menu and the guide; a finished goal is claimed by tapping it.
const DAILY_GOALS = [
  { id: 'wins', text: 'Win 3 battles', stat: 'wins', target: 3, color: ORANGE, reward: { charms: 2, gold: 45 } },
  { id: 'steps', text: 'Walk 2,000 steps', stat: 'steps', target: 2000, color: GREEN, reward: { berries: { gold: 1 }, gold: 30 } },
  { id: 'water', text: 'Catch 1 water type', stat: 'water', target: 1, color: BLUE, reward: { charms: 1, berries: { blue: 2 }, gold: 60 } }
]
const WEEKLY_GOALS = [
  { id: 'wins', text: 'Win 12 battles', stat: 'wins', target: 12, color: ORANGE, reward: { charms: 5, berries: { gold: 1 } } },
  { id: 'steps', text: 'Walk 12,000 steps', stat: 'steps', target: 12000, color: GREEN, reward: { charms: 2, berries: { gold: 3 } } },
  { id: 'water', text: 'Catch 5 water types', stat: 'water', target: 5, color: BLUE, reward: { charms: 4, berries: { blue: 3 } } }
]
// mini achievements: progressive badge tracks on the BADGES tab (each tier reached = one badge)
const BADGE_TRACKS = [
  { id: 'wins', name: 'Battles won', stat: 'wins', color: ORANGE, tiers: [1, 5, 10, 25, 50, 100] },
  { id: 'caught', name: 'Wristlings caught', stat: 'caught', color: GOLD, tiers: [1, 5, 10, 25, 50, 75, 100] },
  { id: 'steps', name: 'Steps walked', stat: 'steps', color: GREEN, tiers: [1000, 10000, 50000, 100000, 250000, 500000, 1000000] },
  { id: 'claims', name: 'Goals claimed', stat: 'claims', color: PURPLE, tiers: [1, 5, 10, 25, 50, 100] },
  { id: 'boss', name: 'Bosses beaten', stat: 'bossWins', color: RED, tiers: [1, 5, 10, 25, 50] },
  { id: 'eggs', name: 'Eggs hatched', stat: 'hatches', color: PINK, tiers: [1, 5, 10, 25, 50] },
  { id: 'evo', name: 'Evolutions', stat: 'evolves', color: LILAC, tiers: [1, 5, 10, 25, 50] },
  { id: 'rare', name: 'Rare catches', stat: 'rare', color: RARITY_COLOR.rare, tiers: [1, 3, 6] },
  { id: 'legend', name: 'Legends caught', stat: 'legend', color: 0xffe9a0, tiers: [1, 2] },
  { id: 'dual', name: 'Dual types caught', stat: 'dual', color: BLUE, tiers: [1, 5, 1] }
].concat(Object.keys(ELEMENTS).map((el) => ({
  id: 'el_' + el,
  name: el.charAt(0).toUpperCase() + el.slice(1) + ' types',
  stat: 'element',
  el,
  color: ELEMENTS[el].color,
  tiers: [1, 5, 1]
})))
// the last tier of elements and dual types is "catch every one of them"
for (const t of BADGE_TRACKS) {
  if (t.stat === 'element') t.tiers[2] = BOOK.filter((id) => elementsOf(SPECIES[id]).indexOf(t.el) >= 0).length
  else if (t.stat === 'dual') t.tiers[2] = BOOK.filter((id) => !!SPECIES[id].el2).length
}
const BADGES_PER_PAGE = 5
const BADGE_MAX_TIERS = BADGE_TRACKS.reduce((n, t) => Math.max(n, t.tiers.length), 0)

// ---------- state ----------
let W = 390
let H = 450
let CX = 195
let st = null
let storage = null
let timer = null
let lastSave = 0
let saveAt = 0 // nonzero when a save is waiting for the UI to settle
let lastMinute = 0
let lastSensor = 0
let lastHeart = 0
let lastFacing = 0
let step = 'start'
const notices = [] // messages shown (one screen each) before the den
let pendingToasts = [] // step rewards waiting for the den to show them
let screen = { name: '', ws: [], poss: [], taps: [], ui: {} }
let scrollAnim = null // active guide scroll: { from, to, t0 }
let lastDrag = 0 // used to ignore a gesture that was really a guide drag
let badgePage = 0 // current page of the BADGES tab

// ---------- small helpers ----------
let timeSensor = null
function now() {
  try {
    if (!timeSensor) timeSensor = new Time()
    return timeSensor.getTime()
  } catch (e) {
    return Date.now()
  }
}
function dayKey(t) {
  const d = new Date(t)
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
}
function hourOf(t) {
  return new Date(t).getHours()
}
function isNight() {
  const h = hourOf(now())
  return h >= 20 || h < 6
}
function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v))
}
function randInt(a, b) {
  return a + Math.floor(Math.random() * (b - a + 1))
}
function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)]
}
function fmt(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

let vib = null
// cat: 'battle' | 'catch' | 'other' - each can be switched off in SETTINGS
function buzz(kind, cat) {
  const set = st && st.settings
  if (set && ((cat === 'battle' && !set.vibBattle) || (cat === 'catch' && !set.vibCatch) || (cat === 'other' && !set.vibOther))) return
  try {
    if (!vib) vib = new Vibrator()
    const mode = kind === 'strong' ? VIBRATOR_SCENE_SHORT_STRONG : kind === 'mid' ? VIBRATOR_SCENE_SHORT_MIDDLE : VIBRATOR_SCENE_SHORT_LIGHT
    vib.stop()
    vib.start({ mode })
  } catch (e) {
    // no vibration motor access: play silently
  }
}

// ---------- creatures ----------
const PRE = {} // species -> the species it evolves from
for (const id in SPECIES) if (SPECIES[id].evo) PRE[SPECIES[id].evo] = id

function statsOf(m) {
  const s = SPECIES[m.sp]
  const L = m.lv
  const mood = m.full < HUNGRY_BELOW ? 1 - MOOD_EFFECT : m.joy >= HAPPY_FROM ? 1 + MOOD_EFFECT : 1
  return {
    hp: Math.floor(((2 * s.hp * L) / 100 + L + 10) * 1.4 * (m.boss ? BOSS_HP_MULT : 1)),
    atk: Math.max(1, Math.floor(((2 * s.atk * L) / 100 + 5) * mood)),
    def: Math.max(1, Math.floor(((2 * s.def * L) / 100 + 5) * mood)),
    spd: Math.floor((2 * s.spd * L) / 100 + 5)
  }
}
function maxHp(m) {
  return statsOf(m).hp
}
// worn out (m.ko) ones sit out until they reach REVIVE_AT
function canFight(m) {
  if (m.ko && m.hp >= maxHp(m) * REVIVE_AT) m.ko = false
  return m.hp >= 1 && !m.ko
}
// below 1 HP counts as worn out, so it reads 0
function hpShown(hp) {
  return hp < 1 ? 0 : Math.ceil(hp)
}
function xpNext(lv) {
  return Math.floor(12 + lv * lv * 1.9)
}
// The 3 move buttons always have the same roles:
//   1. main attack: the strongest move of its own element
//   2. second attack: a move of another element if it knows one (to cover a
//      weakness), otherwise its next strongest attack
//   3. GUARD or BREATHER
// Weaker moves it has outgrown are left out.
function movesOf(m) {
  const s = SPECIES[m.sp]
  const known = s.moves.filter((x) => x[0] <= m.lv).map((x) => x[1])
  const hits = known.filter((id) => MOVES[id].kind === 'hit').sort((a, b) => MOVES[b].pow - MOVES[a].pow)
  const util = known.filter((id) => MOVES[id].kind !== 'hit')
  const main = hits.find((id) => MOVES[id].el === s.el) || hits[0]
  const rest = hits.filter((id) => id !== main)
  const second = rest.find((id) => MOVES[id].el && MOVES[id].el !== s.el) || rest[0]
  const out = [main, second, util[util.length - 1]].filter((id) => id)
  // nothing to guard or rest with yet: fill the third slot with another attack
  for (const id of rest) if (out.length < 3 && out.indexOf(id) < 0) out.push(id)
  return out
}
function newMon(sp, lv) {
  const m = { id: st.nextId++, sp, lv, xp: 0, hp: 0, full: 70, joy: 50 }
  m.hp = maxHp(m)
  return m
}
function monById(id) {
  for (const m of st.mons) if (m.id === id) return m
  return null
}
function partyMons() {
  return st.party.map(monById).filter((m) => m)
}
function leadMon() {
  return monById(st.party[0])
}
function rarityOf(sp) {
  const s = SPECIES[sp]
  if (s.rare) return 'rare'
  if (PRE[sp] || s.time || s.cond) return 'uncommon'
  return 'common'
}

function canEvolve(m) {
  const s = SPECIES[m.sp]
  return !!s.evo && m.lv >= s.evoLv && (!s.evoPai || weeklyPai() >= s.evoPai) && (!s.evoSteps || (m.walked || 0) >= s.evoSteps)
}

// gives XP, levels up, returns the messages to show
function gainXp(m, amount) {
  const out = []
  const name = SPECIES[m.sp].name
  if (m.lv >= MAX_LV) return out
  m.xp += amount
  out.push(name + ' got ' + amount + ' XP')
  const startLv = m.lv
  const learned = []
  while (m.lv < MAX_LV && m.xp >= xpNext(m.lv)) {
    const before = maxHp(m)
    m.xp -= xpNext(m.lv)
    m.lv++
    m.hp = Math.min(maxHp(m), m.hp + (maxHp(m) - before))
    for (const x of SPECIES[m.sp].moves) if (x[0] === m.lv) learned.push(MOVES[x[1]].name)
  }
  // one line for all the levels, however many (a long workout can give 10 at once)
  const gained = m.lv - startLv
  if (gained) out.push(name + ' grew to Lv ' + m.lv + '!' + (gained > 1 ? ' (+' + gained + ' levels)' : ''))
  for (const mv of learned) out.push(name + ' learned ' + mv + '!')
  if (m.lv >= MAX_LV) m.xp = 0
  queueEvolution(m, out, startLv)
  return out
}

function queueEvolution(m, out, startLv) {
  const s = SPECIES[m.sp]
  // a big XP gain can skip over the evolution level; compare the level before
  // the gain so the hint still shows on a multi-level jump
  const justReached = startLv !== undefined ? startLv < s.evoLv : !(m.lv - 1 >= s.evoLv)
  if (out && s.evo && s.evoPai && m.lv >= s.evoLv && weeklyPai() < s.evoPai && justReached)
    out.push(s.name + ' will evolve once your weekly PAI reaches ' + s.evoPai)
  if (out && s.evo && s.evoSteps && m.lv >= s.evoLv && (m.walked || 0) < s.evoSteps && justReached)
    out.push(s.name + ' will evolve after walking ' + fmt(s.evoSteps) + ' steps as your lead')
  if (!canEvolve(m) || st.pendingEvo.indexOf(m.id) >= 0) return
  if (m.joy >= EVOLVE_JOY) st.pendingEvo.push(m.id)
  else if (out) out.push(SPECIES[m.sp].name + ' wants to evolve, but needs more JOY')
}

// time passing: hunger, mood and healing
function passTime(ms, noHeal) {
  if (ms <= 0) return
  const h = ms / 3600000
  for (const m of st.mons) {
    if (st.party.indexOf(m.id) >= 0) {
      // hours of this stretch spent below HUNGRY_BELOW
      const hungryH = Math.max(0, h - Math.max(0, m.full - HUNGRY_BELOW) / FULL_DECAY_PER_HOUR)
      m.full = clamp(m.full - FULL_DECAY_PER_HOUR * h, 0, 100)
      m.joy = clamp(m.joy - JOY_LOSS_HUNGRY * hungryH, 0, 100)
    }
    // benched creatures still heal; only party members get hungry
    if (!noHeal) m.hp = clamp(m.hp + maxHp(m) * HP_REGEN_PER_MIN * h * 60, 0, maxHp(m))
  }
  // free tracks
  const t = now()
  if (!st.freeAt) st.freeAt = t + FREE_TRACK_MIN * 60000
  while (t >= st.freeAt) {
    if (st.tracks < TRACK_CAP) st.tracks++
    st.freeAt += FREE_TRACK_MIN * 60000
    if (st.tracks >= TRACK_CAP && st.freeAt < t) st.freeAt = t + FREE_TRACK_MIN * 60000
  }
}

// ---------- saving ----------
function freshState() {
  return {
    v: 1,
    started: false,
    mons: [],
    party: [],
    teams: [[], [], []], // three saved parties; the active one is `party`
    teamIdx: 0, // which saved party the Party 1 / 2 / 3 tabs have active
    nextId: 1,
    tracks: START_TRACKS,
    freeAt: 0,
    charms: START_CHARMS,
    berries: { red: 2, blue: 2, green: 2, gold: 0 },
    gold: 0, // coins for the shop
    bag: {}, // treats and tools: itemId -> count (berries and charms stay above)
    shop: { day: 0, bought: {}, seenDay: 0 },
    lureUntil: 0, // a Lure's rare boost runs until then
    toolDay: { day: 0, xpcandy: 0 }, // XP Candy uses today
    walk: { day: 0, tracks: 0, berries: 0, charms: 0 },
    train: { day: 0, used: 0 },
    settings: { vibBattle: true, vibCatch: true, vibOther: true, compassDial: true },
    sleepDay: 0,
    restAt: 0, // last den REST: cooldown starts from here
    dream: false,
    dreamDry: 0, // qualifying nights (7h+) without a visit, for the dream visitor's pity timer
    seen: {},
    caught: {},
    favKnown: {},
    pendingEvo: [],
    life: { steps: 0, day: 0, last: 0 }, // steps counted by the game (legend)
    streak: { day: 0, count: 0 }, // days in a row with STREAK_STEPS+ steps (legend)
    legendRest: 0, // the day a streak legend was worn out: it comes back the next day
    egg: null, // the egg you carry: { steps } walked with it
    eggDay: 0, // the last day an egg was found by walking
    eggsWaiting: 0, // eggs won while carrying one: they start after it hatches
    milestones: [], // book rewards already given (creatures caught)
    badges: {}, // book categories completed
    goals: {
      day: 0, // local day the daily progress belongs to
      week: 0, // Monday's day key the weekly progress belongs to
      daily: { wins: 0, steps: 0, water: 0 },
      weekly: { wins: 0, steps: 0, water: 0 },
      claimedDaily: {},
      claimedWeekly: {},
      wins: 0, // lifetime battle wins (mini badges)
      claims: 0, // lifetime claimed goals (mini badges)
      bossWins: 0, // lifetime weekly bosses beaten (mini badges)
      hatches: 0, // lifetime eggs hatched (mini badges)
      evolves: 0 // lifetime evolutions (mini badges)
    },
    week: { key: 0, steps: 0 }, // steps this week (Monday's day key): the boss's level
    bossWon: 0, // the week the boss was beaten
    last: 0
  }
}

// Writing the whole save blocks the JS thread while flash storage is written, and a tap
// that rebuilds a screen used to do it before the new screen could appear. Actions only
// schedule a save; tick() flushes it once the UI has settled (and onDestroy always flushes).
function save() {
  saveAt = now() + SAVE_DELAY_MS
}
function flushSave() {
  saveAt = 0
  lastSave = now()
  st.last = lastSave
  syncTeams()
  let data = st
  try {
    data = Object.assign({}, st, { widget: widgetSummary() })
  } catch (e) {
    // the summary is optional
  }
  try {
    storage.setItem('wristlings', JSON.stringify(data))
  } catch (e) {
    console.log('WRISTLINGS save failed: ' + e)
  }
}

// A short summary for the watch widget (secondary-widget/team-widget.js). It carries the
// rates too, so the widget can move hunger, healing and tracks on while the game is
// closed without knowing the game's formulas. load() ignores it.
function widgetSummary() {
  // an empty active party: show the first saved team that has someone in it
  const ids = st.party.length ? st.party : (st.teams || []).find((t) => t && t.length) || []
  const team = ids.map(monById).filter((x) => x)
  const m = team[0]
  const evo = st.pendingEvo.map(monById).filter((x) => x)[0]
  return {
    t: now(),
    started: st.started && !!m,
    lead: m ? { sp: m.sp, name: SPECIES[m.sp].name, lv: m.lv, el: SPECIES[m.sp].el, el2: SPECIES[m.sp].el2 || null, elName: elName(SPECIES[m.sp]), elColor: ELEMENTS[SPECIES[m.sp].el].color, el2Color: SPECIES[m.sp].el2 ? ELEMENTS[SPECIES[m.sp].el2].color : 0, hp: m.hp, max: maxHp(m), ko: !!m.ko, full: m.full, joy: m.joy } : null,
    team: team.length,
    // the other two team members, shown smaller left and right of the lead
    mates: team.slice(1).map((p) => ({ sp: p.sp, lv: p.lv, hp: p.hp, max: maxHp(p), ko: !!p.ko })),
    resting: !team.some(canFight),
    reviveAt: REVIVE_AT,
    tracks: st.tracks,
    cap: TRACK_CAP,
    freeAt: st.freeAt,
    freeMin: FREE_TRACK_MIN,
    walkDay: st.walk.day,
    walkTracks: st.walk.tracks,
    stepsPerTrack: STEPS_PER_TRACK,
    charms: st.charms,
    caught: Object.keys(st.caught).length,
    total: BOOK.length,
    dream: !!st.dream,
    eggReady: !!(st.egg && st.egg.steps >= eggGoal()),
    evolve: evo ? SPECIES[evo.sp].name : '',
    fullPerHour: FULL_DECAY_PER_HOUR,
    hungryBelow: HUNGRY_BELOW,
    joyPerHour: JOY_LOSS_HUNGRY,
    hpPerMin: HP_REGEN_PER_MIN
  }
}

// Keep the live party (used by battles, the den and the widget) and the three
// saved teams in step. `st.party` is always `st.teams[st.teamIdx]` while playing.
function syncTeams() {
  if (!Array.isArray(st.teams) || st.teams.length !== 3) st.teams = [[], [], []]
  for (let i = 0; i < 3; i++) if (!Array.isArray(st.teams[i])) st.teams[i] = []
  if (!(st.teamIdx >= 0 && st.teamIdx < 3)) st.teamIdx = 0
  st.teams[st.teamIdx] = st.party
}
function setActiveTeam(ids) {
  st.party = ids
  syncTeams()
}
function addToActiveTeam(id) {
  if (st.party.length >= PARTY_MAX || st.party.indexOf(id) >= 0) return false
  st.party.push(id)
  syncTeams()
  return true
}
function removeFromTeams(id) {
  syncTeams()
  for (let i = 0; i < 3; i++) st.teams[i] = st.teams[i].filter((x) => x !== id)
  st.party = st.teams[st.teamIdx]
}

function load() {
  const s = freshState()
  let hadTeams = false
  // if reading throws, let it: build() shows the error and nothing gets saved over
  const raw = storage.getItem('wristlings', '')
  if (raw) {
    try {
      const d = JSON.parse(raw)
      hadTeams = Array.isArray(d.teams)
      for (const k in s) if (d[k] !== undefined) s[k] = d[k]
    } catch (e) {
      console.log('WRISTLINGS could not read save: ' + e)
      storage.setItem('wristlings_broken', raw) // keep a copy before starting over
    }
  }
  // drop anything that points at a species or Wristling that no longer exists
  s.mons = s.mons.filter((m) => SPECIES[m.sp])
  const alive = {}
  for (const m of s.mons) alive[m.id] = true
  const clean = (ids) => {
    const out = []
    if (Array.isArray(ids)) {
      for (const id of ids) if (alive[id] && out.indexOf(id) < 0 && out.length < PARTY_MAX) out.push(id)
    }
    return out
  }
  if (hadTeams) {
    const t = Array.isArray(s.teams) ? s.teams : []
    s.teams = [clean(t[0]), clean(t[1]), clean(t[2])]
    s.teamIdx = clamp(Math.floor(Number(s.teamIdx) || 0), 0, 2)
    s.party = s.teams[s.teamIdx]
  } else {
    // older saves have one party: it becomes Party 1, Party 2 / 3 start empty
    s.party = clean(s.party)
    if (s.started && !s.party.length && s.mons.length) s.party = [s.mons[0].id]
    s.teams = [s.party.slice(), [], []]
    s.teamIdx = 0
    s.party = s.teams[0]
  }
  return s
}

// ---------- the watch: steps, heart rate, sleep ----------
let stepSensor = null
// sensor objects are expensive to construct: create each one once and reuse it
let calSensor = null, batSensor = null, paiSensor = null, hrSensor = null, wxSensor = null
let stepsToday = -1
function readSteps() {
  let n = -1
  try {
    if (!stepSensor) stepSensor = new Step()
    const v = stepSensor.getCurrent()
    if (typeof v === 'number') n = v
  } catch (e) {
    n = -1
  }
  return n
}

function updateSteps() {
  const t = now()
  const g = syncGoals(t)
  stepsToday = readSteps()
  if (stepsToday < 0) return
  const day = dayKey(t)
  if (st.walk.day !== day) st.walk = { day, tracks: 0, berries: 0, charms: 0 }
  // steps counted by the game (a legend), the walking streak, and the lead's own steps
  const life = st.life
  if (life.day !== day) {
    life.day = day
    life.last = 0
  }
  const delta = Math.max(0, stepsToday - life.last)
  life.last = stepsToday
  life.steps += delta
  const lead = leadMon()
  if (lead && delta) {
    lead.walked = (lead.walked || 0) + delta
    queueEvolution(lead)
  }
  // the weekly boss grows with this week's steps; a carried egg moves on with every step
  const wk = weekKey(t)
  if (st.week.key !== wk) st.week = { key: wk, steps: 0 }
  st.week.steps += delta
  if (g && delta) {
    g.daily.steps += delta
    g.weekly.steps += delta
  }
  if (st.egg) st.egg.steps = Math.min(eggGoal(), st.egg.steps + delta)
  if (st.started && !st.egg && st.eggDay !== day && stepsToday >= EGG_FIND_STEPS) {
    st.eggDay = day
    giveEgg()
    pendingToasts.push('Found an EGG! Walk to hatch it')
  }
  if (stepsToday >= STREAK_STEPS && st.streak.day !== day) {
    st.streak.count = st.streak.day === dayKey(now() - 86400000) ? st.streak.count + 1 : 1
    st.streak.day = day
  }
  const w = st.walk
  const tracks = Math.floor(stepsToday / STEPS_PER_TRACK)
  if (tracks > w.tracks) {
    const n = tracks - w.tracks
    w.tracks = tracks
    const before = st.tracks
    st.tracks = Math.min(TRACK_CAP, st.tracks + n)
    if (st.tracks > before) pendingToasts.push('+' + (st.tracks - before) + ' TRACK' + (st.tracks - before > 1 ? 'S' : ''))
  }
  const berries = Math.floor(stepsToday / STEPS_PER_BERRY)
  while (w.berries < berries) {
    w.berries++
    const b = Math.random() < 0.1 ? 'gold' : pick(['red', 'blue', 'green'])
    st.berries[b]++
  }
  const charms = Math.floor(stepsToday / STEPS_PER_CHARM)
  if (charms > w.charms) {
    st.charms += charms - w.charms
    w.charms = charms
  }
}

function stepsToNextTrack() {
  if (stepsToday < 0) return -1
  return STEPS_PER_TRACK - (stepsToday % STEPS_PER_TRACK)
}
function stepsToNextBerry() {
  if (stepsToday < 0) return -1
  return STEPS_PER_BERRY - (stepsToday % STEPS_PER_BERRY)
}
function stepsToNextCharm() {
  if (stepsToday < 0) return -1
  return STEPS_PER_CHARM - (stepsToday % STEPS_PER_CHARM)
}

// minutes today with a pulse well above resting (from the watch's own minute log)
let activeMinutes = -1
function updateHeart() {
  try {
    if (!hrSensor) hrSensor = new HeartRate()
    const hr = hrSensor
    const today = hr.getToday() || []
    let rest = 0
    try {
      rest = hr.getResting()
    } catch (e) {
      rest = 0
    }
    if (!rest || rest < 35 || rest > 120) rest = 65
    const limit = Math.max(rest + 35, 100)
    let n = 0
    for (let i = 0; i < today.length; i++) if (today[i] >= limit && today[i] < 230) n++
    activeMinutes = n
  } catch (e) {
    activeMinutes = -1
  }
  const day = dayKey(now())
  if (st.train.day !== day) st.train = { day, used: 0 }
}
function trainMinutes() {
  return activeMinutes < 0 ? 0 : Math.max(0, Math.min(activeMinutes, TRAIN_XP_CAP_MIN) - st.train.used)
}

function checkSleep() {
  const t = now()
  const day = dayKey(t)
  if (st.sleepDay === day || hourOf(t) < 5 || !st.started) return
  try {
    const sl = new Sleep()
    const info = sl.getInfo()
    if (!info || !info.totalTime) return // no sleep data (yet): try again later
    st.sleepDay = day
    applySleep(info.totalTime)
  } catch (e) {
    console.log('WRISTLINGS no sleep data: ' + e)
  }
}

// a night's sleep (minutes asleep): heals the team, maybe a dream visitor
function applySleep(total) {
  const hours = Math.floor(total / 60) + 'h ' + (total % 60) + 'm'
  const good = total >= GOOD_SLEEP_MIN
  for (const m of st.mons) {
    m.hp = good ? maxHp(m) : Math.max(m.hp, Math.round(maxHp(m) * 0.6))
    m.joy = clamp(m.joy + (good ? 10 : 3), 0, 100)
  }
  let text = good ? 'You slept ' + hours + '. Your whole team is fully rested and happier!' : 'You slept ' + hours + '. Your team got a little rest.'
  // only a full night's sleep (7h+) can bring the dream visitor; a dry streak
  // raises the odds until it is guaranteed after DREAM_PITY_NIGHTS misses
  if (total >= DREAM_SLEEP_MIN && !st.dream) {
    const dry = (st.dreamDry || 0) + 1
    if (dry > DREAM_PITY_NIGHTS || Math.random() < DREAM_CHANCE) {
      st.dream = true
      st.dreamDry = 0
      text += ' Something drifted in from your dreams...'
    } else st.dreamDry = dry
  }
  const lead = leadMon()
  notices.push({ title: 'GOOD MORNING', text, img: lead ? 'mon/' + lead.sp + '.png' : '' })
}

// ---------- more of the real world: weather, weekend, calories, PAI ----------
// Some Wristlings only come out while one of these is true (their "cond" in data.js).
const KCAL_SPAWN = 300 // calories burned today before Kindlepig shows up
const COND_WEIGHT = 3 // a Wristling whose condition is true is this many times as likely
const RAIN_CODES = [1, 5, 7, 10, 12, 15, 18, 19, 20, 21, 24] // watch weather codes for rain / storms
const SUN_CODES = [3]
const FOG_CODES = [13, 14] // fog, haze
const MIST_NIGHT_STEPS = 8000 // Mistlantern also comes out on nights after this many steps
const SNOW_CODES = [2, 6, 8, 9, 16] // snow showers, light / moderate / heavy snow, snowstorm
const LOW_BATTERY = 20 // Ampsnail's line: the watch battery is under this many %
const HALLOWEEN = [[10, 25], [11, 2]] // Pumpkling's line: from 25 Oct to 2 Nov (month, day)
const EASTER_DAYS = [-7, 1] // Easter creatures: from Palm Sunday to Easter Monday (Western or Orthodox Easter)
const NEWYEAR = [[12, 31], [1, 2]] // 31 Dec - 2 Jan (month, day; it wraps round the new year)
const VALENTINE = [[2, 12], [2, 16]] // 12 - 16 Feb
const MIDSUMMER = [[6, 19], [6, 25]] // 19 - 25 Jun (and only at night)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// legends (one per player)
const LEGEND_STEPS = 500000 // one appears once the game has counted this many of your steps (was 1,000,000)
const STREAK_DAYS = 7 // one appears after this many days in a row with...
const STREAK_STEPS = 5000 // ...at least this many steps
const LEGEND_CHANCE = 0.15 // then this often per EXPLORE
// battle extras
const BURN_DMG = 0.08 // a burned creature loses this much of its max HP after each of its moves
const BURN_TURNS = 4
const FREEZE_TURNS = 1 // a frozen creature skips this many turns
const SLEEP_TURNS = [1, 2] // a sleeping one skips 1 to 2 turns (was 1 to 3)
const WEATHER_BOOST = 1.2
const WEATHER_DAMPEN = 0.8
const WEATHER = {
  rain: { name: 'RAIN', boost: 'water', dampen: 'fire' },
  sun: { name: 'SUN', boost: 'fire', dampen: 'water' },
  snow: { name: 'SNOW', boost: 'ice', dampen: 'fire' }
}

let weatherCache = { t: 0, kind: null }
// 'rain' | 'sun' | 'fog' | 'snow' | 'other', or null when the watch has no forecast
function weatherKind() {
  const t = now()
  if (weatherCache.t && t - weatherCache.t < 600000) return weatherCache.kind
  let kind = null
  try {
    if (!wxSensor) wxSensor = new Weather()
    const d = wxSensor.getForecastWeather()
    const today = d && d.forecastData && d.forecastData.data && d.forecastData.data[0]
    if (today)
      kind = RAIN_CODES.indexOf(today.index) >= 0 ? 'rain' : SUN_CODES.indexOf(today.index) >= 0 ? 'sun' : FOG_CODES.indexOf(today.index) >= 0 ? 'fog' : SNOW_CODES.indexOf(today.index) >= 0 ? 'snow' : 'other'
  } catch (e) {
    kind = null
  }
  weatherCache = { t, kind }
  return kind
}
function isWeekendAfternoon() {
  const d = new Date(now())
  const day = d.getDay()
  return (day === 0 || day === 6) && d.getHours() >= 12 && d.getHours() < 18
}
function kcalToday() {
  let n = 0
  try {
    if (!calSensor) calSensor = new Calorie()
    n = calSensor.getCurrent() || 0
  } catch (e) {
    n = 0
  }
  return n
}
// watch battery in %, or -1 if unknown
function batteryLevel() {
  try {
    if (!batSensor) batSensor = new Battery()
    const v = batSensor.getCurrent()
    return typeof v === 'number' ? v : -1
  } catch (e) {
    return -1
  }
}
// '31 Dec - 2 Jan' from [[12, 31], [1, 2]]
function dateRange(r) {
  return r[0][1] + ' ' + MONTHS[r[0][0] - 1] + ' - ' + r[1][1] + ' ' + MONTHS[r[1][0] - 1]
}
function isHalloween() {
  const d = new Date(now())
  const md = (d.getMonth() + 1) * 100 + d.getDate()
  return md >= HALLOWEEN[0][0] * 100 + HALLOWEEN[0][1] && md <= HALLOWEEN[1][0] * 100 + HALLOWEEN[1][1]
}
// true while today's date is inside [[month, day], [month, day]] (it may wrap round New Year)
function inDates(r) {
  const d = new Date(now())
  const md = (d.getMonth() + 1) * 100 + d.getDate()
  const a = r[0][0] * 100 + r[0][1]
  const b = r[1][0] * 100 + r[1][1]
  return a <= b ? md >= a && md <= b : md >= a || md <= b
}
// Easter Sunday of a year: Western (Gregorian) and Orthodox (Julian, shown as a Gregorian date)
function easterDays(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const west = new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1, 12)
  const jd = (19 * (y % 19) + 15) % 30
  const je = (2 * (y % 4) + 4 * (y % 7) - jd + 34) % 7
  const julian = new Date(y, Math.floor((jd + je + 114) / 31) - 1, ((jd + je + 114) % 31) + 1, 12)
  const east = new Date(julian.getTime() + 13 * 86400000) // Julian -> Gregorian (1900 - 2099)
  return [west, east]
}
function isEaster() {
  const t = new Date(now())
  const noon = new Date(t.getFullYear(), t.getMonth(), t.getDate(), 12).getTime()
  return easterDays(t.getFullYear()).some((e) => {
    const k = Math.round((noon - e.getTime()) / 86400000)
    return k >= EASTER_DAYS[0] && k <= EASTER_DAYS[1]
  })
}
// days in a row with STREAK_STEPS+ steps (0 once a day was missed)
function streakNow() {
  const d = st.streak.day
  return d === dayKey(now()) || d === dayKey(now() - 86400000) ? st.streak.count : 0
}
function weeklyPai() {
  let n = 0
  try {
    if (!paiSensor) paiSensor = new Pai()
    n = paiSensor.getTotal() || 0
  } catch (e) {
    n = 0
  }
  return n
}
// ---------- compass ----------
// The watch reports where its 12 o'clock (the top) points: 0 = north, 90 = east.
// It only runs on the den and battle screens, to save battery.
const FACE_TOLERANCE = 30 // degrees either side that still count as "facing north / east"
const NEEDLE_TOLERANCE = 45 // degrees either side that count as facing where Needlefin points
const NEEDLE_FLEE = 0.5 // chance a compass creature gets away after your turn if you were not facing it
const DUSK_HOURS = [17, 21] // Gloamstag: facing west between these hours
const NOON_HOURS = [11, 15] // Sunquill: facing south between these hours
const SPIN_WINDOW_MS = 30000 // Whirlwisp: a full turn on the den this recently before you explore
const SPIN_DEG = 330 // ...this many degrees counts as a full turn
const STEADY_MS = 8000 // Stillbill: hold one heading on the den this long before you explore
const STEADY_DEG = 15 // ...staying within this many degrees
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const DIR_WORDS = ['NORTH', 'NORTH-EAST', 'EAST', 'SOUTH-EAST', 'SOUTH', 'SOUTH-WEST', 'WEST', 'NORTH-WEST']
let compass = null
const onCompass = () => {}
function compassOn() {
  if (compass) return
  try {
    compass = new Compass()
    compass.onChange(onCompass)
    compass.start()
  } catch (e) {
    compass = null
  }
}
function compassOff() {
  if (!compass) return
  try {
    compass.offChange(onCompass)
    compass.stop()
  } catch (e) {
    // already stopped
  }
  compass = null
}
// degrees the top of the watch points, or -1 if unknown (no compass / not calibrated)
function heading() {
  if (!compass) return -1
  try {
    if (!compass.getStatus()) return -1
    const a = compass.getDirectionAngle()
    return typeof a === 'number' ? a : -1
  } catch (e) {
    return -1
  }
}
function angleGap(a, b) {
  const g = Math.abs(a - b) % 360
  return g > 180 ? 360 - g : g
}
function dirIndex(a) {
  return Math.round(a / 45) % 8
}
function facing(target, tolerance) {
  const h = heading()
  return h >= 0 && angleGap(h, target) <= tolerance
}

// recent compass readings on the den, for the spin and steady-heading creatures
let headings = []
function trackHeading(h, t) {
  if (h < 0) return
  headings.push({ t, h })
  const keep = Math.max(SPIN_WINDOW_MS, STEADY_MS) + 1000
  while (headings.length && t - headings[0].t > keep) headings.shift()
}
function spunAround() {
  const t = now()
  let turn = 0
  let prev = null
  for (const r of headings) {
    if (t - r.t > SPIN_WINDOW_MS) continue
    if (prev) {
      let d = r.h - prev.h
      if (d > 180) d -= 360
      if (d < -180) d += 360
      turn += d
    }
    prev = r
  }
  return Math.abs(turn) >= SPIN_DEG
}
function heldSteady() {
  const t = now()
  const recent = headings.filter((r) => t - r.t <= STEADY_MS + 600)
  if (!recent.length || t - recent[0].t < STEADY_MS - 600 || t - recent[recent.length - 1].t > 1500) return false
  const last = recent[recent.length - 1].h
  return recent.every((r) => angleGap(r.h, last) <= STEADY_DEG)
}

function condMet(c) {
  if (c === 'north') return facing(0, FACE_TOLERANCE)
  if (c === 'dawn') return hourOf(now()) >= 5 && hourOf(now()) < 9 && facing(90, FACE_TOLERANCE)
  if (c === 'compass') return heading() >= 0
  if (c === 'mist') return weatherKind() === 'fog' || (isNight() && stepsToday >= MIST_NIGHT_STEPS)
  if (c === 'weekend') return isWeekendAfternoon()
  if (c === 'rain') return weatherKind() === 'rain'
  if (c === 'sun') return weatherKind() === 'sun' && !isNight()
  if (c === 'kcal') return kcalToday() >= KCAL_SPAWN
  if (c === 'dusk') return hourOf(now()) >= DUSK_HOURS[0] && hourOf(now()) < DUSK_HOURS[1] && facing(270, FACE_TOLERANCE)
  if (c === 'south') return hourOf(now()) >= NOON_HOURS[0] && hourOf(now()) < NOON_HOURS[1] && facing(180, FACE_TOLERANCE)
  if (c === 'spin') return spunAround()
  if (c === 'steady') return heldSteady()
  if (c === 'battery') {
    const b = batteryLevel()
    return b >= 0 && b < LOW_BATTERY
  }
  if (c === 'halloween') return isHalloween()
  if (c === 'december') return new Date(now()).getMonth() === 11
  if (c === 'easter') return isEaster()
  if (c === 'newyear') return inDates(NEWYEAR)
  if (c === 'valentine') return inDates(VALENTINE)
  if (c === 'midsummer') return inDates(MIDSUMMER)
  if (c === 'friday13') {
    const d = new Date(now())
    return d.getDay() === 5 && d.getDate() === 13
  }
  return true
}

// ---------- widgets ----------
// Every widget is recorded by wrap() so a screen can be moved as one layer by
// applying the same offset to all of them.
function makeWidget(type, params) {
  return createWidget(type, params)
}
function wrap(w, extra, params) {
  const o = { w, x: params ? params.x : undefined, y: params ? params.y : undefined, h: params ? params.h : undefined }
  if (extra) for (const k in extra) o[k] = extra[k]
  o.bx = o.x
  o.by = o.y
  screen.ws.push(w)
  screen.poss.push(o)
  return o
}
function mkRect(x, y, w, h, color, radius) {
  const p = { x, y, w, h, radius: radius || 0, color }
  return wrap(makeWidget(widget.FILL_RECT, p), { b: p }, p)
}
function mkRing(x, y, w, h, color, radius, lw) {
  const p = { x, y, w, h, radius, line_width: lw, color }
  return wrap(makeWidget(widget.STROKE_RECT, p), { b: p }, p)
}
function mkText(x, y, w, h, size, color, alignH, text, alignV) {
  const p = {
    x, y, w, h,
    text: text || '',
    text_size: size,
    color,
    align_h: alignH === undefined ? align.CENTER_H : alignH,
    align_v: alignV === undefined ? align.CENTER_V : alignV,
    text_style: text_style.WRAP
  }
  return wrap(makeWidget(widget.TEXT, p), { t: text || '', c: color, tp: p }, p)
}
function mkImg(x, y, src) {
  const p = { x, y, src }
  return wrap(makeWidget(widget.IMG, p), { src, x, y, v: true }, p)
}
function setText(o, v) {
  if (o.sh) setText(o.sh, v)
  if (o.t === v) return
  o.t = v
  // keep the style blob in sync: prop.MORE must not reset text to ''
  if (o.tp) o.tp.text = v
  o.w.setProperty(prop.TEXT, v)
}
function setTextColor(o, c) {
  if (o.c === c) return
  o.c = c
  o.w.setProperty(prop.COLOR, c)
}
function setTextStyle(o, changes) {
  const b = o.tp || o.b
  if (!b) return
  let same = true
  for (const k in changes) if (b[k] !== changes[k]) same = false
  if (same) return
  for (const k in changes) b[k] = changes[k]
  if (changes.color !== undefined) o.c = changes.color
  if (changes.x !== undefined) o.x = changes.x
  if (changes.y !== undefined) o.y = changes.y
  o.w.setProperty(prop.MORE, b)
}
function setVisible(o, v) {
  if (o.sh) setVisible(o.sh, v)
  if (o.v === v) return
  o.v = v
  o.w.setProperty(prop.VISIBLE, v)
}
function setRect(o, changes) {
  let same = true
  for (const k in changes) if (o.b[k] !== changes[k]) same = false
  if (same) return
  for (const k in changes) o.b[k] = changes[k]
  o.w.setProperty(prop.MORE, o.b)
}
function setSrc(o, src) {
  if (o.src === src) return
  o.src = src
  try {
    o.w.setProperty(prop.SRC, src)
  } catch (e) {
    o.w.setProperty(prop.MORE, { x: o.x, y: o.y, src })
  }
}

// a bar: background + fill
function mkBar(x, y, w, h, color) {
  const bg = mkRect(x, y, w, h, INK, h / 2)
  const fill = mkRect(x, y, w, h, color, h / 2)
  return { bg, fill, x, y, w, h, color }
}
function setBar(bar, frac, color) {
  const w = Math.max(0, Math.round(bar.w * clamp(frac, 0, 1)))
  setRect(bar.fill, { w: Math.max(w, 1), color: color || bar.color })
  setVisible(bar.fill, w > 0)
}
function hpColor(frac) {
  return frac > 0.5 ? GREEN : frac > 0.2 ? GOLD : RED
}

// a tappable button
// ---------- art: pre-rendered UI images (made by tools/ui.cjs, sizes in uiart.js) ----------
function artSrc(key) {
  return 'ui/' + key + '.png'
}
function artSize(key) {
  return ART[key] || [0, 0]
}
function mkArt(x, y, key) {
  return mkImg(x, y, artSrc(key))
}
// centred on the screen horizontally
function mkArtC(y, key) {
  return mkArt(Math.round(CX - artSize(key)[0] / 2), y, key)
}

// text with a dark drop shadow, readable on top of pictures
// The biggest font size (max down to min) at which `text` fits a w x h box.
// Calibrated on the watch: a character is about 0.52 x the size wide and a line
// about 1.28 x the size tall; we assume a bit wider (word wrapping wastes space).
const CHAR_W = 0.58
const LINE_H = 1.32
// the real width of one line of text (the engine measures it; else an estimate)
function textW(text, size) {
  try {
    const r = getTextLayout(String(text), { text_size: size, text_width: 1000, wrapped: 0 })
    if (r && typeof r.width === 'number' && r.width > 0) return r.width
  } catch (e) {
    // fall through to the estimate
  }
  return String(text).length * size * 0.62
}
// the biggest size at which a one-line name fits in w
function nameSize(text, w, max, min) {
  for (let size = max; size > min; size--) if (textW(text, size) <= w) return size
  return min
}
// one name size for every battle: the biggest at which the longest species name still
// fits its panel (two-element names have the narrower box), so no name looks odd
let battleNameSizeCache = 0
function battleNameSize() {
  if (!battleNameSizeCache) {
    // only the longest few names can decide it: measuring every species is slow
    const longest = Object.keys(SPECIES).map((id) => SPECIES[id]).sort((a, b) => b.name.length - a.name.length).slice(0, 6)
    let size = 22
    for (const sp of longest) size = Math.min(size, nameSize(sp.name, sp.el2 ? 94 : 104, 22, 11))
    battleNameSizeCache = size
  }
  return battleNameSizeCache
}
// put a name in its box at the biggest size that fits (the shadow follows)
function fitName(o, text, x, w, max, min) {
  const size = nameSize(text, w, max, min)
  setTextStyle(o, { x, w, text_size: size })
  if (o.sh) setTextStyle(o.sh, { x: x + 1, w, text_size: size })
  setText(o, text)
}
function fitSize(text, w, h, max, min) {
  for (let size = max; size > min; size--) {
    const perLine = Math.max(1, Math.floor(w / (size * CHAR_W)))
    let lines = 0
    for (const para of String(text).split('\n')) lines += Math.max(1, Math.ceil(para.length / perLine))
    if (lines * size * LINE_H <= h) return size
  }
  return min
}

function mkTextS(x, y, w, h, size, color, alignH, text, alignV) {
  const sh = mkText(x + 1, y + 2, w, h, size, INK, alignH, text, alignV)
  const o = mkText(x, y, w, h, size, color, alignH, text, alignV)
  o.sh = sh
  return o
}

// a button made of one picture (the label is usually baked into it).
// opts.label: extra text on top (for labels that change, like move names)
// opts.badge: a gold bubble in the corner for a number
// opts.offKey: the picture when disabled (default: key + '_off' if it exists)
function mkArtButton(x, y, key, fn, opts) {
  opts = opts || {}
  const [w, h] = artSize(key)
  const b = { key, on: true, x, y, w, h, fixedOff: !!opts.offKey }
  b.offKey = opts.offKey || (ART[key + '_off'] ? key + '_off' : key)
  b.img = mkArt(x, y, key)
  if (opts.label !== undefined) b.txt = mkTextS(x, y + (opts.labelY || 0), w, opts.labelH || h - 6, opts.size || 20, WHITE, align.CENTER_H, opts.label)
  if (opts.badge) {
    const small = opts.badgeSize && opts.badgeSize < 30
    const bs = small ? opts.badgeSize : 30
    const bx = opts.badgeLeft ? x - (small ? 4 : 6) : x + w - bs + (small ? 4 : 6)
    const by = y - (small ? 4 : 8)
    b.badgeImg = mkArt(bx, by, small ? 'badge_s' : 'badge')
    b.badgeTxt = mkText(bx, by, bs, bs, small ? 12 : 16, INK, align.CENTER_H, '')
    setVisible(b.badgeImg, false)
    setVisible(b.badgeTxt, false)
  }
  addTap(x, y, w, h, () => {
    if (b.on) fn()
    else if (b.offFn) b.offFn()
  })
  return b
}
function setArtButton(b, on, key) {
  if (key && key !== b.key) {
    b.key = key
    if (!b.fixedOff) b.offKey = ART[key + '_off'] ? key + '_off' : key
  }
  b.on = on
  setSrc(b.img, artSrc(on ? b.key : b.offKey))
  if (b.txt) setTextColor(b.txt, on ? WHITE : DIM)
}
function setBadge(b, n) {
  const show = n > 0
  setVisible(b.badgeImg, show)
  setVisible(b.badgeTxt, show)
  if (show) setText(b.badgeTxt, n > 99 ? '99' : String(n))
}
// a tab chip in the SHOP / GOALS header style: pnl_tab picture, gold label + underline when active
function tabChip(x, y, w, h, label, on, fn) {
  mkArt(x, y, 'pnl_tab')
  const text = mkTextS(x, y, w, h, 16, on ? GOLD : LILAC, align.CENTER_H, label)
  const line = mkRect(x + 14, y + h + 1, w - 28, 3, GOLD, 1)
  if (!on) setVisible(line, false)
  if (fn) addTap(x, y - 2, w, h + 6, fn)
  return { text, line }
}
function setTabChip(chip, on) {
  setTextColor(chip.text, on ? GOLD : LILAC)
  setVisible(chip.line, on)
}

// the picture behind each screen
function bgFor(name) {
  if (name === 'den') return isNight() ? 'bg_den_night' : 'bg_den_day'
  if (name === 'battle') return isNight() ? 'bg_battle_night' : 'bg_battle_day'
  if (name === 'catch' || name === 'evolve') return 'bg_spot'
  return 'bg_menu'
}

function addTap(x, y, w, h, fn) {
  screen.taps.push({ x, y, w, h, fn })
}

// ---------- screens ----------
function clearWidgets(ws) {
  if (!ws) return
  for (const w of ws) {
    try {
      if (typeof deleteWidget === 'function') deleteWidget(w)
      else w.setProperty(prop.VISIBLE, false)
    } catch (e) {
      try {
        w.setProperty(prop.VISIBLE, false)
      } catch (e2) {
        // already gone
      }
    }
  }
}
function clearScreen() {
  clearWidgets(screen.ws)
}

function ease(p) {
  return 1 - (1 - p) * (1 - p)
}

function gotoBack(name, arg) {
  goto(name, arg)
}

// The full-screen touch layer sits on top of each screen so taps use screen coordinates.
function makeTouchLayer() {
  const touch = createWidget(widget.TEXT, { x: 0, y: 0, w: W, h: H, text: '', text_size: 10, color: BG })
  screen.touch = touch
  touch.addEventListener(event.CLICK_DOWN, (e) => onDown(e))
  try {
    touch.addEventListener(event.CLICK_UP, (e) => onUp(e))
  } catch (e) {
    // no finger-lift events: taps fire on touch-down after a short wait
  }
  try {
    touch.addEventListener(event.MOVE, (e) => onMove(e))
  } catch (e) {
    // no drag events: guide still scrolls with swipes
  }
  return touch
}
// widgets made after the screen was built sit above its touch layer: make a fresh
// touch layer on top again so taps still reach it
function raiseTouchLayer() {
  const old = screen.touch
  const i = screen.ws.indexOf(old)
  if (i >= 0) screen.ws.splice(i, 1)
  clearWidgets([old])
  screen.ws.push(makeTouchLayer())
}
function buildScreen(name, arg) {
  screen = { name, ws: [], poss: [], taps: [], ui: {}, arg, instant: false }
  // one full-screen picture instead of a fill + shapes: cheap to draw
  if (name === 'den' || name === 'battle') compassOn()
  else compassOff()
  screen.ui.bg = mkArt(0, 0, bgFor(name))
  SCREENS[name](arg)
  // toast (above the screen, below the touch layer)
  screen.ui.toastBg = mkArt(CX - 160, 60, 'pnl_toast')
  screen.ui.toast = mkText(CX - 150, 62, 300, 62, 17, WHITE, align.CENTER_H, '')
  setVisible(screen.ui.toastBg, false)
  setVisible(screen.ui.toast, false)
  screen.toastUntil = 0
  // touch layer stays put so taps always use screen coordinates
  screen.ws.push(makeTouchLayer())
  if (!READ_ONLY_SCREENS[name]) save()
}

// Screens switch immediately. The old slide animation pushed a property update for
// every widget on BOTH screens on each tick, and ignored taps while it ran; on the
// watch that made every menu tap feel late.
function goto(name, arg) {
  step = 'goto ' + name
  scrollAnim = null
  clearScreen()
  buildScreen(name, arg)
}

function toast(msg, color) {
  const u = screen.ui
  if (!u.toast) return
  // show first, then change: a hidden widget may not redraw its new content
  setVisible(u.toastBg, true)
  setVisible(u.toast, true)
  setText(u.toast, msg)
  setTextColor(u.toast, color || WHITE)
  screen.toastUntil = now() + 2200
}

// where to go "home": evolutions first, then notices, then the den
function home() {
  // An empty active party has no lead to show in the den: stay on TEAM,
  // where the empty slots offer + to add one.
  if (!st.party.length) {
    goto('team', undefined)
    return
  }
  checkBook()
  // JOY or PAI may have caught up since the last level-up
  for (const m of st.mons) queueEvolution(m)
  st.pendingEvo = st.pendingEvo.filter((id) => {
    const m = monById(id)
    return m && canEvolve(m)
  })
  if (st.pendingEvo.length) return goto('evolve', st.pendingEvo[0])
  if (notices.length) return goto('notice', notices.shift())
  goto('den')
}

// ---------- starter ----------
function buildStarter() {
  const u = screen.ui
  u.sel = -1
  mkArtC(8, 't_logo')
  mkTextS(20, 62, W - 40, 28, 20, LILAC, align.CENTER_H, 'Pick your first partner')
  u.cards = STARTERS.map((sp, i) => {
    const x = 14 + i * 122
    const card = mkArt(x, 98, 'pnl_card')
    mkImg(x + 3, 104, 'mon/' + sp + '_b.png')
    mkTextS(x, 216, 118, 30, 22, WHITE, align.CENTER_H, SPECIES[sp].name)
    const s = SPECIES[sp]
    drawElDots(x + 59 - (elementsOf(s).length > 1 ? 6 : 0), 242, s, 10)
    mkText(x, 254, 118, 26, 18, ELEMENTS[s.el].color, align.CENTER_H, elName(s))
    addTap(x, 98, 118, 186, () => {
      u.sel = i
      u.cards.forEach((c, j) => setSrc(c, artSrc(j === i ? 'pnl_card_sel' : 'pnl_card')))
      setArtButton(u.go, true)
      setText(u.pick, SPECIES[sp].name + ' it is? Tap CHOOSE!')
      setTextColor(u.pick, GOLD)
    })
    return card
  })
  u.pick = mkTextS(30, 290, W - 60, 60, 18, LILAC, align.CENTER_H, 'Walk to find wild Wristlings. REST on the den heals them. Feed them berries.')
  u.go = mkArtButton(55, 354, 'btn_choose', () => {
    const m = newMon(STARTERS[u.sel], STARTER_LV)
    m.full = 80
    m.joy = 60
    st.mons.push(m)
    st.teamIdx = 0
    setActiveTeam([m.id])
    st.seen[m.sp] = true
    st.caught[m.sp] = true
    st.started = true
    st.freeAt = now() + FREE_TRACK_MIN * 60000
    notices.push({ title: SPECIES[m.sp].name + '!', text: 'Your new partner. You have ' + st.tracks + ' tracks: tap EXPLORE to find wild Wristlings.', img: 'mon/' + m.sp + '.png' })
    home()
  })
  setArtButton(u.go, false)
}

// ---------- den (home) ----------
function buildDen() {
  const u = screen.ui
  u.resting = false
  updateSteps()
  updateHeart()
  lastHeart = now()
  // top: purple goal star, two small centered chips, gold shop button
  u.goalsBtn = mkArtButton(46, 16, 'btn_goals', () => goto('goals', 0, 1), { badge: true, badgeSize: 20 })
  mkArt(87, 10, 'pnl_chip_s')
  mkArt(93, 12, 'ico_paw')
  u.tracks = mkTextS(125, 10, 62, 32, 18, GOLD, align.LEFT, '')
  mkArt(199, 10, 'pnl_chip_s')
  mkArt(205, 12, 'ico_charm')
  u.charms = mkTextS(237, 10, 62, 32, 18, 0x8fe6ff, align.LEFT, '')
  u.shopBtn = mkArtButton(310, 16, 'btn_shop', () => goto('shop', { tab: 'shop' }, 1), { badge: true, badgeSize: 20, badgeLeft: true })
  u.walk = mkTextS(2, 44, W - 4, 34, 13, WHITE, align.CENTER_H, '')
  // compass on the right: shown when SETTINGS > Compass dial is on (the default);
  // the red needle points the way you face, the hint sits under the dial
  u.compass = mkArt(285, 80, 'ico_compass_off')
  u.compassMsg = mkTextS(258, 158, 132, 34, 13, WHITE, align.CENTER_H, '')
  setVisible(u.compass, false)
  setVisible(u.compassMsg, false)
  // the egg you carry, left of your lead: it fills up as you walk, tap it to check or hatch
  u.egg = mkArt(26, 104, 'ico_egg')
  u.eggTxt = mkText(14, 156, 68, 20, 14, LILAC, align.CENTER_H, '')
  addTap(14, 96, 68, 84, eggTap)
  // the lead creature standing on the grass
  u.shadow = mkRect(CX - 50, 184, 100, 12, isNight() ? 0x123020 : 0x2f7a34, 6)
  u.img = mkImg(CX - 64, DEN_MON_Y, 'mon/' + leadMon().sp + '.png')
  u.hopAt = -1e9
  // tap your lead: a little hop
  addTap(CX - 64, DEN_MON_Y, 128, 120, () => {
    u.hopAt = now()
    buzz('light', 'other')
  })
  u.name = mkTextS(30, 194, W - 60, 30, 26, WHITE, align.CENTER_H, '')
  const row = (y, label, color) => {
    mkText(44, y - 4, 60, 20, 15, LILAC, align.LEFT, label)
    const bar = mkBar(100, y, 196, 12, color)
    const val = mkText(300, y - 4, 60, 20, 15, LILAC, align.LEFT, '')
    return { bar, val }
  }
  u.hp = row(238, 'HP', GREEN)
  u.food = row(258, 'FOOD', ORANGE)
  u.joy = row(278, 'JOY', PINK)
  u.status = mkTextS(24, 284, W - 48, 34, 15, DIM, align.CENTER_H, '')
  // Zzz floating over the lead during the short REST nap
  u.restZzz = [[214, 118, 0, 16, 'z'], [228, 98, 220, 20, 'Z'], [240, 74, 440, 24, 'Z']].map(([x, y, delay, size, txt]) => {
    const w = mkTextS(x, y, 36, size + 8, size, delay === 0 ? LILAC : delay === 220 ? WHITE : GOLD, align.LEFT, txt)
    setVisible(w, false)
    return { w, x0: x, y0: y, delay }
  })
  u.explore = mkArtButton(45, 316, 'btn_explore', explore, { badge: true })
  // a Lure's remaining time sits on the lower right of EXPLORE while it works
  // (clear of the tracks badge in the top right corner)
  u.lureBg = mkRect(266, 347, 96, 22, 0x2a2350, 11)
  u.lureTxt = mkTextS(266, 347, 96, 22, 12, GOLD, align.CENTER_H, '')
  setVisible(u.lureBg, false)
  setVisible(u.lureTxt, false)
  const bx = [34, 116, 198, 280]
  u.rest = mkArtButton(bx[0], 378, 'btn_rest', rest)
  u.rest.offFn = () => restWaitToast()
  mkArtButton(bx[1], 378, 'btn_team', () => goto('team', undefined, 1))
  mkArtButton(bx[2], 378, 'btn_book', () => goto('book', 0, 1))
  u.train = mkArtButton(bx[3], 378, 'btn_train', train, { badge: true })
  u.train.offFn = () => toast(activeMinutes < 0 ? 'No heart rate data' : 'Get your pulse up: active minutes = XP', PINK)
  mkText(34, 430, W - 68, 18, 13, DIM, align.CENTER_H, 'left: BAG   right: BOSS   up: SETTINGS')
  updateDen()
}

function updateDen() {
  const u = screen.ui
  const m = leadMon()
  const s = SPECIES[m.sp]
  syncGoals()
  setText(u.tracks, st.tracks + '/' + TRACK_CAP)
  setText(u.charms, String(st.charms))
  setBadge(u.goalsBtn, claimableGoals())
  const shop = syncShop()
  setBadge(u.shopBtn, shop.seenDay !== dayKey(now()) || (st.gold || 0) >= SHOP_CHEAPEST ? 1 : 0)
  if (stepsToday < 0) {
    setText(u.walk, 'no step counter: free track every 2 hours')
  } else {
    const nextTrack = stepsToNextTrack()
    const nextBerry = stepsToNextBerry()
    const nextCharm = stepsToNextCharm()
    const trackTxt = st.tracks >= TRACK_CAP ? 'tracks full' : 'track in ' + fmt(nextTrack)
    const eggTxt = st.egg
      ? (st.egg.steps >= eggGoal() ? 'egg ready' : 'egg in ' + fmt(Math.max(0, eggGoal() - st.egg.steps)))
      : (st.eggDay !== dayKey(now()) ? 'egg in ' + fmt(Math.max(0, EGG_FIND_STEPS - stepsToday)) : '')
    setText(u.walk, trackTxt + (eggTxt ? '  ·  ' + eggTxt : '') + '  ·  charm in ' + fmt(nextCharm) + '  ·  berry in ' + fmt(nextBerry))
  }
  setSrc(u.img, 'mon/' + m.sp + '.png')
  setText(u.name, s.name + '  Lv ' + m.lv)
  const mx = maxHp(m)
  setBar(u.hp.bar, m.hp / mx, hpColor(m.hp / mx))
  setText(u.hp.val, hpShown(m.hp) + '/' + mx)
  setBar(u.food.bar, m.full / 100)
  setText(u.food.val, Math.round(m.full) + '')
  setBar(u.joy.bar, m.joy / 100)
  setText(u.joy.val, Math.round(m.joy) + '')
  const egg = !!st.egg
  const eggReady = egg && st.egg.steps >= eggGoal()
  setVisible(u.egg, egg)
  setVisible(u.eggTxt, egg)
  if (egg) {
    setSrc(u.egg, artSrc(eggReady ? 'ico_egg_ready' : 'ico_egg'))
    const left = Math.max(0, eggGoal() - st.egg.steps)
    setText(u.eggTxt, eggReady ? 'TAP!' : fmt(left))
    setTextColor(u.eggTxt, eggReady ? GOLD : LILAC)
  }
  let status = 'Walk to find more Wristlings'
  let sc = LILAC
  let keep = false // an important one: never swapped for the coming-up line
  if (st.dream) {
    status = 'A DREAM VISITOR is waiting!'
    sc = PURPLE
    keep = true
  } else if (eggReady) {
    status = 'Your egg is hatching: tap it!'
    sc = GOLD
    keep = true
  } else if (!partyMons().some(canFight)) {
    status = 'Your team is resting...'
    sc = RED
    keep = true
  } else if (m.full < HUNGRY_BELOW) {
    status = s.name + ' is hungry: -10% power'
    sc = ORANGE
  } else if (canEvolve(m) && m.joy < EVOLVE_JOY) {
    status = s.name + ' needs JOY to evolve'
    sc = PINK
  } else if (condMet('battery')) {
    status = 'Low battery: something hungry for power is near'
    sc = ORANGE
  } else if (condMet('mist')) {
    status = 'Mist is rising: a lantern flickers'
    sc = LILAC
  } else if (condMet('rain')) {
    status = 'Rainy day: watery Wristlings are out'
    sc = BLUE
  } else if (condMet('sun')) {
    status = 'Sunny day: something bright hops around'
    sc = GOLD
  } else if (isWeekendAfternoon()) {
    status = 'Weekend afternoon: something sleepy is near'
    sc = GREEN
  } else if (condMet('kcal')) {
    status = fmt(KCAL_SPAWN) + ' kcal burned: a warm piglet sniffs around'
    sc = ORANGE
  } else if (m.joy >= HAPPY_FROM) {
    status = s.name + ' is happy: +10% power'
    sc = PINK
  } else if (stepsToday >= RARE_WALK_STEPS) {
    status = fmt(RARE_WALK_STEPS) + ' steps! Something big stirs...'
    sc = GOLD
  } else if (hourOf(now()) >= 11 && hourOf(now()) < 14) {
    status = 'Noon: the sun is at its strongest'
    sc = GOLD
  } else if (isNight() && isFullMoon()) {
    status = 'Full moon: something silver is out tonight'
    sc = WHITE
  } else if (activeMinutes >= RARE_ACTIVE_MIN) {
    status = 'Your heart worked hard today: something stirs...'
    sc = ORANGE
  } else if (isNight()) {
    status = 'Night: Shadow Wristlings are out'
    sc = PURPLE
  }
  // every other 10 seconds: a seasonal event that is about to start
  const up = keep ? '' : upcoming()
  if (up && Math.floor(now() / 10000) % 2 === 1) {
    status = up
    sc = GOLD
  }
  // the short REST nap keeps the status line over the usual message
  if (u.resting) {
    status = 'Resting... Zzz'
    sc = LILAC
    keep = true
  }
  setText(u.status, status)
  setTextColor(u.status, sc)
  updateFacing()
  if (st.dream) setArtButton(u.explore, true, 'btn_dream')
  else setArtButton(u.explore, true, st.tracks > 0 ? 'btn_explore' : 'btn_notracks')
  setBadge(u.explore, st.dream ? 0 : st.tracks)
  const lureOn = lureActive()
  setVisible(u.lureBg, lureOn)
  setVisible(u.lureTxt, lureOn)
  if (lureOn) setText(u.lureTxt, 'LURE ' + Math.max(1, Math.ceil((st.lureUntil - now()) / 60000)) + 'm')
  const tm = trainMinutes()
  setArtButton(u.train, tm > 0)
  setBadge(u.train, tm)
  setArtButton(u.rest, !u.resting && now() >= restReadyAt())
}

// ---------- den: free REST (50% party heal after a short nap) ----------
function restReadyAt() {
  return (st.restAt || 0) + REST_COOLDOWN_MS
}
function needsRest() {
  return partyMons().some((m) => m.hp < maxHp(m) - 0.01 || m.ko)
}
function restWaitText() {
  const sec = Math.max(1, Math.ceil((restReadyAt() - now()) / 1000))
  if (sec < 60) return sec + 's'
  const mins = Math.ceil(sec / 60)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h ? h + 'h' + (m ? ' ' + m + 'm' : '') : m + 'm'
}
function restWaitToast() {
  toast('REST ready in ' + restWaitText(), LILAC)
}
function rest() {
  const u = screen.ui
  if (!u || u.resting) return
  if (now() < restReadyAt()) return restWaitToast()
  if (!needsRest()) return toast('Your team is already at full HP!', GREEN)
  for (const m of partyMons()) {
    const mx = maxHp(m)
    m.hp = Math.min(mx, m.hp + Math.ceil(mx * DEN_REST_HEAL))
    if (m.ko && m.hp >= mx * REVIVE_AT) m.ko = false
  }
  st.restAt = now()
  save()
  u.resting = true
  u.restT0 = now()
  u.restZzz.forEach((z) => setVisible(z.w, false))
  setArtButton(u.rest, false)
  setText(u.status, 'Resting... Zzz')
  setTextColor(u.status, LILAC)
  updateFacing()
}

function finishRest() {
  const u = screen.ui
  if (!u || !u.resting) return
  u.resting = false
  u.restZzz.forEach((z) => setVisible(z.w, false))
  buzz('light', 'other')
  updateDen()
  toast('Rested! Party healed ' + pct(DEN_REST_HEAL) + ' HP', GREEN)
}

function tickRest(t) {
  const u = screen.ui
  if (!u || !u.rest) return
  if (u.resting) {
    const ms = t - u.restT0
    for (const z of u.restZzz) {
      const local = ms - z.delay
      if (local < 0) {
        setVisible(z.w, false)
        continue
      }
      const p = Math.min(1, local / 1100)
      setVisible(z.w, true)
      setPos(z.w, z.x0 + p * 5, z.y0 - p * 18)
    }
    if (ms >= REST_ANIM_MS) finishRest()
    return
  }
  // the button wakes up again the moment the cooldown ends
  const ready = t >= restReadyAt()
  if (u.rest.on !== ready) setArtButton(u.rest, ready)
}

// ---------- den: the lead breathes ----------
// A slow up-and-down bob (the shadow narrows as it rises). Happy ones bob a bit
// quicker, hungry ones slow and low, a worn-out one rests. Tapping it makes it hop.
// Only moves the picture when a whole pixel changes, so it costs almost nothing.
const DEN_MON_Y = 62
const BOB_PX = 3 // how high it rises
const BOB_MS = 2400 // one breath
const BOB_HAPPY_MS = 1600
const BOB_HUNGRY_MS = 3400
const HOP_PX = 16
const HOP_MS = 420

function denIdle(t) {
  const u = screen.ui
  if (!u.img || !u.shadow) return
  const m = leadMon()
  let dy = 0
  if (u.resting) {
    // sleepy breathing: sink a little and bob slowly
    const period = 1800
    dy += 3 + 1.5 * (0.5 - 0.5 * Math.cos((2 * Math.PI * (t % period)) / period))
  } else if (canFight(m)) {
    const hungry = m.full < HUNGRY_BELOW
    const period = hungry ? BOB_HUNGRY_MS : m.joy >= HAPPY_FROM ? BOB_HAPPY_MS : BOB_MS
    const amp = hungry ? BOB_PX / 2 : BOB_PX
    dy -= amp * (0.5 - 0.5 * Math.cos((2 * Math.PI * (t % period)) / period))
  }
  const ht = t - u.hopAt
  if (ht < HOP_MS) dy -= HOP_PX * Math.sin((Math.PI * ht) / HOP_MS)
  dy = Math.round(dy)
  setPos(u.img, CX - 64, DEN_MON_Y + dy)
  // the shadow gets a little narrower the higher it is
  const w = Math.round(100 + dy * 1.5)
  setRect(u.shadow, { x: CX - Math.round(w / 2), w })
}

// what the compass has to say: [text, colour]
function compassLine() {
  if (condMet('north')) return ['Something shimmers in the cold', 0x8fe6ff]
  if (condMet('dawn')) return ['A lark sings at sunrise', GOLD]
  if (condMet('dusk')) return ['Antlers glow in the sunset', GOLD]
  if (condMet('south')) return ['Something bristles in the sun', GOLD]
  if (spunAround()) return ['spun! Tap EXPLORE', PINK]
  if (heldSteady()) return ['steady: tap EXPLORE', GREEN]
  return ['', WHITE]
}

// the compass on the den, refreshed often (shown when SETTINGS > Compass dial is on)
function updateFacing() {
  const u = screen.ui
  if (!u.compass) return
  const h = heading()
  trackHeading(h, now())
  const show = !!(compass && st.settings.compassDial !== false)
  setVisible(u.compass, show)
  setVisible(u.compassMsg, show)
  if (!show) return
  setSrc(u.compass, artSrc(h < 0 ? 'ico_compass_off' : 'ico_compass_' + dirIndex(h)))
  // the facing direction is in the dial already, so the line under it is just the hint
  const [line, color] = h < 0 ? ['calibrate', 0x8fe6ff] : compassLine()
  setText(u.compassMsg, line)
  setTextColor(u.compassMsg, color)
}

function explore() {
  const party = partyMons()
  if (!party.some(canFight)) return toast('Your team needs rest first', RED)
  if (st.dream) {
    st.dream = false
    const lv = clamp(leadMon().lv - 1, 3, MAX_LV)
    return startBattle(enemyMon('lullamoth', lv), true)
  }
  if (st.tracks <= 0) {
    const n = stepsToNextTrack()
    return toast(n > 0 ? 'Walk ' + n + ' steps for a track' : 'Out of tracks: walk a little!', GOLD)
  }
  st.tracks--
  startBattle(rollWild(), false)
}

function rollWild() {
  const lead = leadMon()
  const night = isNight()
  const h = hourOf(now())
  // legends (one per player), then the rare ones (see RARE_* in the balance section)
  const legend = legendReady()
  if (legend && Math.random() < LEGEND_CHANCE) return enemyMon(legend, clamp(lead.lv + 1, 10, MAX_LV))
  const lucky = lureActive() ? LURE_RARE_MULT : 1
  for (const r of RARES) if (r.when() && Math.random() < Math.min(1, r.chance * lucky)) return enemyMon(r.id, clamp(lead.lv, 6, MAX_LV))
  const ok = (id) => {
    const s = SPECIES[id]
    if (s.rare || (!night && s.time === 'night') || (s.cond && !condMet(s.cond))) return false
    // keep strong single-stage species out of early-game fights
    if (!PRE[id] && !s.evo && lead.lv < 10 && s.hp + s.atk + s.def >= 180) return false
    return true
  }
  const base = BOOK.filter((id) => ok(id) && !PRE[id])
  const evolved = BOOK.filter((id) => ok(id) && PRE[id] && (!PRE[PRE[id]] || lead.lv >= WILD_FINAL_LV))
  let sp
  if (lead.lv >= WILD_EVOLVED_LV && evolved.length && Math.random() < WILD_EVOLVED_CHANCE) sp = pick(evolved)
  else {
    // at night the Shadow line is three times as likely
    const bag = []
    for (const id of base) {
      bag.push(id)
      if (night && SPECIES[id].el === 'shadow') bag.push(id, id)
      // creatures tied to weather, weekend, calories or the compass are easier to meet while it lasts
      if (SPECIES[id].cond) for (let k = 1; k < (SPECIES[id].condWeight || COND_WEIGHT); k++) bag.push(id)
    }
    sp = pick(bag)
  }
  // early on wild ones are never above your lead's level
  let lv = clamp(lead.lv + (lead.lv < 10 ? randInt(-3, 0) : randInt(-3, 1)), 2, MAX_LV)
  if (PRE[sp]) lv = Math.max(lv, SPECIES[PRE[sp]].evoLv)
  return enemyMon(sp, lv)
}

// days since the last new moon (0 - 29.5); 14.8 is full moon
function moonAge(t) {
  const SYNODIC = 29.530588853
  const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14) // a known new moon
  const a = ((t - NEW_MOON) / 86400000) % SYNODIC
  return a < 0 ? a + SYNODIC : a
}
function isFullMoon() {
  return Math.abs(moonAge(now()) - 29.530588853 / 2) <= FULL_MOON_DAYS
}
// the rare ones: each only while its moment lasts, then in `chance` of explores
const RARES = [
  { id: 'solarion', chance: RARE_NOON_CHANCE, when: () => hourOf(now()) >= 11 && hourOf(now()) < 14, text: 'Only between 11:00 and 14:00', guide: 'noon, 11:00 - 14:00' },
  { id: 'boulderon', chance: RARE_WALK_CHANCE, when: () => stepsToday >= RARE_WALK_STEPS, text: 'Only after ' + fmt(RARE_WALK_STEPS) + ' steps in a day', guide: fmt(RARE_WALK_STEPS) + ' steps in a day' },
  { id: 'midnyx', chance: RARE_MIDNIGHT_CHANCE, when: () => hourOf(now()) === 23 || hourOf(now()) === 0, text: 'Only between 23:00 and 01:00', guide: 'around midnight, 23:00 - 01:00' },
  { id: 'pulsarex', chance: RARE_ACTIVE_CHANCE, when: () => activeMinutes >= RARE_ACTIVE_MIN, text: 'Only after ' + RARE_ACTIVE_MIN + ' minutes of high heart rate today (the same minutes as TRAIN)', guide: RARE_ACTIVE_MIN + ' high-heart-rate minutes in a day' },
  { id: 'selenyx', chance: RARE_MOON_CHANCE, when: () => isNight() && isFullMoon(), text: 'Only at night around a full moon', guide: 'a full-moon night' }
]
// ---------- step eggs ----------
const CALENDAR = ['halloween', 'december', 'easter', 'newyear', 'valentine', 'midsummer', 'friday13']
function giveEgg() {
  if (st.egg) st.eggsWaiting++
  else st.egg = { steps: 0 }
}
// what can hatch: first forms and singles, but no rares and nothing seasonal
function eggPool() {
  return BOOK.filter((id) => !PRE[id] && !SPECIES[id].rare && CALENDAR.indexOf(SPECIES[id].cond) < 0)
}
function hatchEgg() {
  if (!st.egg || st.egg.steps < eggGoal()) return
  const pool = eggPool()
  const fresh = pool.filter((id) => !st.caught[id])
  const sp = fresh.length && Math.random() < EGG_NEW_CHANCE ? pick(fresh) : pick(pool)
  const m = newMon(sp, Math.max(EGG_HATCH_LV, Math.floor(leadMon().lv / 2)))
  m.full = 80
  m.joy = 80
  st.mons.push(m)
  const first = !st.caught[sp]
  st.caught[sp] = true
  st.seen[sp] = true
  const g = syncGoals()
  if (g) g.hatches++
  let where = 'It is waiting in your team list.'
  if (addToActiveTeam(m.id)) where = 'It joined your party!'
  st.egg = null
  if (st.eggsWaiting > 0) {
    st.eggsWaiting--
    st.egg = { steps: 0 }
  }
  notices.push({ title: 'IT HATCHED!', text: 'Out came ' + (first ? 'a NEW one: ' : '') + SPECIES[sp].name + ', Lv ' + m.lv + '! ' + where + (st.egg ? ' Your next egg is warming up.' : ''), img: 'mon/' + sp + '.png' })
  buzz('mid', 'catch')
  home()
}
function eggTap() {
  if (!st.egg) return toast('Walk ' + fmt(EGG_FIND_STEPS) + ' steps in a day to find an egg', GOLD)
  if (st.egg.steps >= eggGoal()) return hatchEgg()
  toast(fmt(eggGoal() - st.egg.steps) + ' more steps to hatch' + (st.eggsWaiting ? ' (+' + st.eggsWaiting + ' waiting)' : ''), GOLD)
}

// ---------- book rewards ----------
// a badge for each book category, once every creature in it is caught
const BADGES = [
  { id: 'everyday', name: 'Everyday', has: (s) => !s.cond && !s.time && !s.rare },
  { id: 'night', name: 'Night', has: (s) => s.time === 'night' && !s.cond },
  { id: 'weather', name: 'Weather', has: (s) => ['rain', 'sun', 'mist'].indexOf(s.cond) >= 0 },
  { id: 'life', name: 'Daily life', has: (s) => ['kcal', 'weekend', 'battery'].indexOf(s.cond) >= 0 },
  { id: 'compass', name: 'Compass', has: (s) => ['compass', 'north', 'dawn', 'dusk', 'south', 'spin', 'steady'].indexOf(s.cond) >= 0 },
  { id: 'calendar', name: 'Calendar', has: (s) => CALENDAR.indexOf(s.cond) >= 0 },
  { id: 'rare', name: 'Rare', has: (s) => s.rare && !s.legend },
  { id: 'legend', name: 'Legends', has: (s) => !!s.legend }
]
function badgeCount(b) {
  const ids = BOOK.filter((id) => b.has(SPECIES[id]))
  return [ids.filter((id) => st.caught[id]).length, ids.length]
}
function rewardText(charms, gold, egg) {
  const parts = [charms + ' charms']
  if (gold) parts.push(gold + ' Gold Berr' + (gold > 1 ? 'ies' : 'y'))
  if (egg) parts.push('an EGG')
  return parts.slice(0, -1).join(', ') + (parts.length > 1 ? ' and ' : '') + parts[parts.length - 1]
}
function nextMilestone() {
  return MILESTONES.find((x) => st.milestones.indexOf(x[0]) < 0) || null
}
// give any book reward that is due (called on the way home)
function checkBook() {
  if (!st.started) return
  const n = BOOK.filter((id) => st.caught[id]).length
  for (const [at, charms, gold, egg] of MILESTONES) {
    if (n < at || st.milestones.indexOf(at) >= 0) continue
    st.milestones.push(at)
    st.charms += charms
    st.berries.gold += gold
    if (egg) giveEgg()
    notices.push({ title: at + ' CAUGHT!', text: 'Your book reached ' + at + ' Wristlings. Reward: ' + rewardText(charms, gold, egg) + '.', img: '' })
  }
  for (const b of BADGES) {
    const [got, all] = badgeCount(b)
    if (st.badges[b.id] || !all || got < all) continue
    st.badges[b.id] = true
    st.charms += BADGE_CHARMS
    st.berries.gold += BADGE_GOLD
    notices.push({ title: 'BADGE: ' + b.name.toUpperCase(), text: 'You caught every ' + b.name.toLowerCase() + ' Wristling! Reward: ' + rewardText(BADGE_CHARMS, BADGE_GOLD, false) + '.', img: '' })
  }
}

// ---------- daily goals, weekly goals & mini badges ----------
// Roll the daily and weekly counters when midnight or Monday passes. Safe to call
// often: every read goes through here first.
function syncGoals(t) {
  if (!st) return null
  if (!st.goals) st.goals = freshState().goals
  const g = st.goals
  if (!g.daily) g.daily = { wins: 0, steps: 0, water: 0 }
  if (!g.weekly) g.weekly = { wins: 0, steps: 0, water: 0 }
  if (!g.claimedDaily) g.claimedDaily = {}
  if (!g.claimedWeekly) g.claimedWeekly = {}
  if (g.wins === undefined) g.wins = 0
  if (g.claims === undefined) g.claims = 0
  if (g.bossWins === undefined) g.bossWins = 0
  if (g.hatches === undefined) g.hatches = 0
  if (g.evolves === undefined) g.evolves = 0
  const when = t || now()
  const day = dayKey(when)
  const wk = weekKey(when)
  if (g.day !== day) {
    g.day = day
    g.daily = { wins: 0, steps: 0, water: 0 }
    g.claimedDaily = {}
  }
  if (g.week !== wk) {
    g.week = wk
    g.weekly = { wins: 0, steps: 0, water: 0 }
    g.claimedWeekly = {}
  }
  return g
}
function goalList(weekly) {
  return weekly ? WEEKLY_GOALS : DAILY_GOALS
}
function goalProgress(g, weekly, goal) {
  const p = weekly ? g.weekly : g.daily
  return Math.min(goal.target, p[goal.stat] || 0)
}
function goalClaimed(g, weekly, goal) {
  const c = weekly ? g.claimedWeekly : g.claimedDaily
  return !!c[goal.id]
}
function goalReady(g, weekly, goal) {
  return goalProgress(g, weekly, goal) >= goal.target && !goalClaimed(g, weekly, goal)
}
function claimableGoals() {
  const g = syncGoals()
  if (!g) return 0
  let n = 0
  for (const weekly of [false, true]) for (const goal of goalList(weekly)) if (goalReady(g, weekly, goal)) n++
  return n
}
function goalRewardText(reward) {
  const parts = []
  if (reward.charms) parts.push(reward.charms + ' charm' + (reward.charms === 1 ? '' : 's'))
  for (const b of BERRIES) {
    const n = reward.berries && reward.berries[b.id]
    if (n) parts.push(n + ' ' + (n === 1 ? b.name : b.name.replace(/y$/, 'ies')))
  }
  if (reward.gold) parts.push(reward.gold + ' gold')
  return parts.join(' + ')
}
function claimGoal(weekly, goal) {
  const g = syncGoals()
  if (goalClaimed(g, weekly, goal)) return
  if (goalProgress(g, weekly, goal) < goal.target) return toast('Goal not finished yet', LILAC)
  const claimed = weekly ? g.claimedWeekly : g.claimedDaily
  claimed[goal.id] = true
  g.claims++
  const r = goal.reward
  if (r.charms) st.charms += r.charms
  if (r.berries) for (const b in r.berries) st.berries[b] += r.berries[b]
  if (r.gold) addGold(r.gold)
  save()
  buzz('mid', 'other')
  updateGoalCards(g, weekly)
  toast('+' + goalRewardText(r) + '!', GOLD)
}
// ---------- goal badges: progressive tracks, one badge per tier reached ----------
function caughtWhere(fn) {
  let n = 0
  for (const id of BOOK) if (st.caught[id] && SPECIES[id] && fn(SPECIES[id])) n++
  return n
}
function badgeTrackValue(track) {
  const g = syncGoals()
  if (track.stat === 'wins') return (g && g.wins) || 0
  if (track.stat === 'claims') return (g && g.claims) || 0
  if (track.stat === 'steps') return (st.life && st.life.steps) || 0
  if (track.stat === 'bossWins') return (g && g.bossWins) || 0
  if (track.stat === 'hatches') return (g && g.hatches) || 0
  if (track.stat === 'evolves') return (g && g.evolves) || 0
  if (track.stat === 'caught') return caughtWhere(() => true)
  if (track.stat === 'rare') return caughtWhere((s) => !!s.rare && !s.legend)
  if (track.stat === 'legend') return caughtWhere((s) => !!s.legend)
  if (track.stat === 'dual') return caughtWhere((s) => !!s.el2)
  if (track.stat === 'element') return caughtWhere((s) => elementsOf(s).indexOf(track.el) >= 0)
  return 0
}
function badgeTrackUnlocked(track, value) {
  let n = 0
  for (const at of track.tiers) if (value >= at) n++
  return n
}
function badgeTotals() {
  let done = 0
  let total = 0
  for (const t of BADGE_TRACKS) {
    done += badgeTrackUnlocked(t, badgeTrackValue(t))
    total += t.tiers.length
  }
  return { done, total }
}
// compact tier labels (1k, 25k, 1M ...) so the steps track fits on one line
function badgeTierLabel(track, at) {
  if (track.id !== 'steps') return fmt(at)
  if (at >= 1000000) return at / 1000000 + 'M'
  if (at >= 1000) return at / 1000 + 'k'
  return String(at)
}

// ---------- the weekly boss ----------
// Monday's day key: the week the boss belongs to
function weekKey(t) {
  const d = new Date(t)
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7), 12).getTime())
}
// fully evolved ones that stay put in battle (no compass ones) and are not seasonal
function bossPool() {
  return BOOK.filter((id) => PRE[id] && !SPECIES[id].evo && SPECIES[id].cond !== 'compass' && CALENDAR.indexOf(SPECIES[id].cond) < 0)
}
function bossNow() {
  const pool = bossPool()
  const wk = weekKey(now())
  const steps = st.week.key === wk ? st.week.steps : 0
  return { sp: pool[(Math.floor(wk / 7) * 31) % pool.length], lv: clamp(BOSS_MIN_LV + Math.floor(steps / BOSS_STEPS_PER_LV), BOSS_MIN_LV, BOSS_MAX_LV), won: st.bossWon === wk }
}
function bossReward(lv) {
  return { charms: 2 + Math.floor(lv / 8), gold: lv >= 24 ? 2 : 1, egg: lv >= BOSS_EGG_LV, coins: BOSS_GOLD }
}
// the boss's reward line, distinct from the pickups (gold berries vs gold coins)
function bossRewardText(r) {
  return rewardText(r.charms, r.gold, r.egg) + ' + ' + r.coins + ' gold'
}
function fightBoss() {
  const b = bossNow()
  if (b.won) return toast('Beaten! A new boss comes on Monday', GOLD)
  if (!partyMons().some(canFight)) return toast('Your team needs rest first', RED)
  const e = enemyMon(b.sp, b.lv)
  e.boss = true
  e.hp = maxHp(e)
  startBattle(e, false)
}
function buildBoss() {
  const b = bossNow()
  const r = bossReward(b.lv)
  const left = 7 - ((new Date(now()).getDay() + 6) % 7)
  const reset = 'Resets Monday (' + left + ' day' + (left === 1 ? '' : 's') + ')'
  mkArtC(8, 't_boss')
  mkText(30, 50, W - 60, 20, 15, LILAC, align.CENTER_H, b.won ? reset : 'New boss in ' + left + ' day' + (left === 1 ? '' : 's'))
  mkArt(CX - 70, 72, 'plate140')
  mkImg(CX - 64, 76, 'mon/' + b.sp + '.png')
  mkTextS(30, 208, W - 60, 30, 24, WHITE, align.CENTER_H, SPECIES[b.sp].name + '  Lv ' + b.lv)
  const bs = SPECIES[b.sp]
  const bName = elName(bs)
  const bW = (elementsOf(bs).length > 1 ? 26 : 13) + bName.length * 8
  const bX = CX - bW / 2
  drawElDots(bX, 238, bs, 10)
  mkText(bX + (elementsOf(bs).length > 1 ? 26 : 13), 234, bW - (elementsOf(bs).length > 1 ? 26 : 13), 20, 14, ELEMENTS[bs.el].color, align.LEFT, bName)
  const text = b.won
    ? 'Beaten this week!\n' + reset + '.'
    : 'It gains a level for every ' + fmt(BOSS_STEPS_PER_LV) + ' steps you walk this week. Win: ' + bossRewardText(r) + '.\n' + reset + '.'
  mkTextS(34, 256, W - 68, 58, fitSize(text, W - 68, 58, 16, 12), b.won ? GREEN : LILAC, align.CENTER_H, text)
  mkArtButton(45, 316, b.won ? 'btn_fight_off' : 'btn_fight', fightBoss)
  mkArtButton(95, 380, 'btn_back', () => home())
}

// ---------- coming up ----------
// a seasonal event that starts within UPCOMING_DAYS days, for the den ('' if none)
function upcoming() {
  const t = new Date(now())
  const easters = easterDays(t.getFullYear())
  for (let k = 1; k <= UPCOMING_DAYS; k++) {
    const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() + k, 12)
    const m = d.getMonth() + 1
    const day = d.getDate()
    const when = k === 1 ? 'tomorrow' : 'in ' + k + ' days'
    const starts = (r) => r[0][0] === m && r[0][1] === day
    if (starts(HALLOWEEN)) return 'Coming up: Halloween ones arrive ' + when
    if (m === 12 && day === 1) return 'Coming up: December ones arrive ' + when
    if (starts(NEWYEAR)) return 'Coming up: New Year ones ' + when
    if (starts(VALENTINE)) return 'Coming up: Valentine\'s ones ' + when
    if (starts(MIDSUMMER)) return 'Coming up: midsummer nights ' + when
    if (easters.some((e) => dayKey(e.getTime() + EASTER_DAYS[0] * 86400000) === dayKey(d.getTime()))) return 'Coming up: Easter week starts ' + when
    if (d.getDay() === 5 && day === 13) return 'Coming up: Friday the 13th ' + when
  }
  // full moon: tonight is not one yet, but a night in the next days is
  const night = (k) => { const n = new Date(t.getFullYear(), t.getMonth(), t.getDate() + k, 23).getTime(); return Math.abs(moonAge(n) - 29.530588853 / 2) <= FULL_MOON_DAYS }
  if (!night(0)) for (let k = 1; k <= UPCOMING_DAYS; k++) if (night(k)) return 'Coming up: full moon ' + (k === 1 ? 'tomorrow night' : 'in ' + k + ' days')
  return ''
}

// a legend that may appear now, if any
function legendReady() {
  for (const id of BOOK) {
    const s = SPECIES[id]
    if (!s.legend || st.caught[id]) continue
    if (s.legend === 'steps' && st.life.steps >= LEGEND_STEPS) return id
    if (s.legend === 'streak' && streakNow() >= STREAK_DAYS && st.legendRest !== dayKey(now())) return id
  }
  return null
}

function enemyMon(sp, lv) {
  const m = { id: 0, sp, lv, xp: 0, hp: 0, full: 70, joy: 50 }
  m.hp = maxHp(m)
  return m
}

function train() {
  const tm = trainMinutes()
  if (tm <= 0) return
  const m = leadMon()
  const used = Math.min(tm, TRAIN_XP_CAP_MIN)
  const xp = used * (TRAIN_XP_BASE + m.lv)
  st.train.used += tm
  m.joy = clamp(m.joy + 5, 0, 100)
  const msgs = gainXp(m, xp)
  for (const p of partyMons()) {
    if (p === m) continue
    p.joy = clamp(p.joy + 2, 0, 100)
    msgs.push(...gainXp(p, Math.floor(xp / 2)).filter((x) => x.indexOf(' XP') < 0))
  }
  notices.push({ title: 'TRAINING', text: used + ' active minutes today' + (tm > used ? ' (' + TRAIN_XP_CAP_MIN + ' max)' : '') + '!\n' + msgs.join('\n'), img: 'mon/' + m.sp + '.png' })
  buzz('mid', 'other')
  home()
}

// ---------- battle ----------
// pIdx: who is really fighting (the game logic). showIdx: who the screen shows. A turn is
// worked out at once and then played back as messages, so showIdx only changes when
// the "Go, X!" message appears.
const B = { enemy: null, pIdx: 0, showIdx: 0, queue: [], until: 0, busy: false, shown: { p: 0, e: 0 }, target: { p: 0, e: 0 }, guard: { p: false, e: false }, rests: { p: 0, e: 0 }, blink: null, over: false }

// the creature the battle screen is showing right now (see B.showIdx)
function shownMon() {
  return monById(st.party[B.showIdx])
}
function activeMon() {
  return monById(st.party[B.pIdx])
}
// round-robin: start just after `skip`, so a faint doesn't always call the same mate
function nextHealthy(skip) {
  const n = st.party.length
  if (!n) return -1
  for (let k = 1; k <= n; k++) {
    const i = (skip + k + n) % n
    const m = monById(st.party[i])
    if (i !== skip && m && canFight(m)) return i
  }
  return -1
}

function startBattle(enemy, dream) {
  B.enemy = enemy
  B.pIdx = Math.max(0, nextHealthy(-1))
  B.showIdx = B.pIdx
  B.queue = []
  B.until = 0
  B.busy = false
  B.over = false
  B.guard = { p: false, e: false }
  B.rests = { p: 0, e: 0 }
  B.status = { p: null, e: null }
  B.weather = battleWeather()
  B.blink = null
  B.later = []
  B.entered = false
  B.fx = { e: newFx(), p: newFx(), flash: 0, flashColor: 0 }
  B.shown.e = B.target.e = enemy.hp
  B.shown.p = B.target.p = activeMon().hp
  st.seen[enemy.sp] = true
  say(enemy.boss ? 'BOSS ' + SPECIES[enemy.sp].name + ' steps up!' : (dream ? 'A dreamy ' : 'A wild ') + SPECIES[enemy.sp].name + (dream ? ' drifted in!' : ' wandered in!'), null, 750)
  if (B.weather) say(weatherLine(B.weather), null, 1000)
  // a compass creature points somewhere: face it, or it may get away
  B.needle = SPECIES[enemy.sp].cond === 'compass' ? randInt(0, 7) * 45 : null
  if (B.needle !== null) say('It points ' + DIR_WORDS[dirIndex(B.needle)] + '! Face it or it may flee', null, 1400)
  goto('battle')
}

// today's forecast in battle: 'rain' | 'sun' (daytime) | 'snow', or null
function battleWeather() {
  const k = weatherKind()
  return k === 'rain' || k === 'snow' || (k === 'sun' && !isNight()) ? k : null
}
function weatherLine(w) {
  const x = WEATHER[w]
  return x.name + ': ' + ELEMENTS[x.boost].name + ' moves +' + pct(WEATHER_BOOST - 1) + ', ' + ELEMENTS[x.dampen].name + ' -' + pct(1 - WEATHER_DAMPEN)
}
function weatherMult(el) {
  const x = B.weather && WEATHER[B.weather]
  if (!x || !el) return 1
  return el === x.boost ? WEATHER_BOOST : el === x.dampen ? WEATHER_DAMPEN : 1
}
// how well a move hits a creature: its element(s), the attacker's own-element bonus, the weather
function hitMult(mvEl, me, foe) {
  const f = SPECIES[foe.sp]
  const own = mvEl && elementsOf(SPECIES[me.sp]).indexOf(mvEl) >= 0 ? SAME_ELEMENT_BONUS : 1
  return effectiveness(mvEl, f.el, f.el2) * own * weatherMult(mvEl)
}
// a creature's element(s) as text: FIRE, or WATER/ELEC for two
function elName(s) {
  return s.el2 ? SHORT[s.el] + '/' + SHORT[s.el2] : ELEMENTS[s.el].name
}
function drawElDots(x, y, s, size) {
  const d = size || 10
  const gap = d <= 8 ? 2 : 3
  const els = elementsOf(s)
  const out = [mkRect(x, y, d, d, ELEMENTS[els[0]].color, d / 2)]
  if (els[1]) out.push(mkRect(x + d + gap, y, d, d, ELEMENTS[els[1]].color, d / 2))
  return out
}
function setElDots(dots, s) {
  const els = elementsOf(s)
  setRect(dots[0], { color: ELEMENTS[els[0]].color })
  if (dots[1]) {
    setRect(dots[1], { color: els[1] ? ELEMENTS[els[1]].color : INK })
    setVisible(dots[1], !!els[1])
  }
}

// ---------- status: burn, freeze, sleep ----------
const STATUS = {
  burn: { label: 'BURN', color: 0xff8a3d, got: ' was burned!', end: "'s burn healed" },
  freeze: { label: 'FROZEN', color: 0x8fe6ff, got: ' was frozen solid!', end: ' thawed out!' },
  sleep: { label: 'ASLEEP', color: 0xc8c0ff, got: ' fell asleep!', end: ' woke up!' }
}
function canGetStatus(m, kind, side) {
  if (B.status[side] || m.hp < 1) return false
  const els = elementsOf(SPECIES[m.sp])
  return !(kind === 'burn' && els.indexOf('fire') >= 0) && !(kind === 'freeze' && els.indexOf('ice') >= 0)
}
function applyStatus(side, m, kind) {
  const turns = kind === 'burn' ? BURN_TURNS : kind === 'freeze' ? FREEZE_TURNS : randInt(SLEEP_TURNS[0], SLEEP_TURNS[1])
  B.status[side] = { kind, turns }
  const who = (side === 'e' ? 'Wild ' : '') + SPECIES[m.sp].name
  say(who + STATUS[kind].got, () => popText(side, STATUS[kind].label, STATUS[kind].color), 800)
}
// a burned creature loses HP after it moves. Returns false when it was worn out.
function burnTick(side) {
  const me = side === 'p' ? activeMon() : B.enemy
  const b = B.status[side]
  if (!b || b.kind !== 'burn' || me.hp < 1 || B.over) return true
  const who = (side === 'e' ? 'Wild ' : '') + SPECIES[me.sp].name
  const dmg = Math.max(1, Math.round(maxHp(me) * BURN_DMG))
  me.hp = Math.max(0, me.hp - dmg)
  const v = me.hp
  say(who + ' is hurt by its burn', () => {
    B.target[side] = v
    popText(side, '-' + dmg, STATUS.burn.color)
  }, 700)
  b.turns--
  if (b.turns <= 0 && me.hp >= 1) {
    B.status[side] = null
    say(who + STATUS.burn.end, null, 600)
  }
  if (me.hp < 1) {
    if (side === 'e') enemyFainted()
    else playerFainted()
    return false
  }
  return true
}

// queue a battle message; fn runs when the message appears
function say(text, fn, ms) {
  B.queue.push({ text, fn, ms: ms === undefined ? (text ? MSG_MS : 0) : ms })
}

// ---------- battle effects ----------
// Each side has timestamps for its animations: lunge (attacking), shake (hit),
// drop (fainting), enter (sliding in) and a popping damage number.
const MSG_MS = 800
const ENEMY_POS = { x: 236, y: 26 }
const PLAYER_POS = { x: 30, y: 148 }
const LUNGE_MS = 220
const SHAKE_MS = 360
const DROP_MS = 420
const ENTER_MS = 450
const POP_MS = 750
const HIT_DELAY_MS = 170 // the hit lands as the lunge reaches the target

function newFx() {
  return { lunge: -1e9, shake: -1e9, drop: 0, enter: -1e9, pop: -1e9, vis: true }
}

function later(ms, fn) {
  B.later.push({ at: now() + ms, fn })
}

// a number (or word) that floats up from a sprite
function popText(side, text, color) {
  const o = screen.ui.pop && screen.ui.pop[side]
  if (!o) return
  // show first, then change: a hidden widget may not redraw its new content
  setVisible(o, true)
  setText(o, text)
  setTextColor(o, color)
  B.fx[side].pop = now()
}

// Moves a widget. Rects/rings use MORE; text/img use X/Y (safe across Zepp).
function setPos(o, x, y, force) {
  x = Math.round(x)
  y = Math.round(y)
  if (o.sh) setPos(o.sh, x + 1, y + 2, force)
  if (!force && o.x === x && o.y === y) return
  try {
    if (o.b && o.t === undefined && o.src === undefined) {
      if (force || o.b.x !== x || o.b.y !== y) {
        o.b.x = x; o.b.y = y
        o.w.setProperty(prop.MORE, o.b)
      }
    } else if (o.src !== undefined) {
      if (force || o.x !== x) o.w.setProperty(prop.X, x)
      if (force || o.y !== y) o.w.setProperty(prop.Y, y)
    } else {
      if (force || o.x !== x) o.w.setProperty(prop.X, x)
      if (force || o.y !== y) o.w.setProperty(prop.Y, y)
    }
  } catch (e) {
    try {
      if (o.b) o.w.setProperty(prop.MORE, Object.assign({}, o.b, { x, y }))
      else if (o.src !== undefined) o.w.setProperty(prop.MORE, { x, y, src: o.src })
      else o.w.setProperty(prop.MORE, { x, y, w: o.pw || o.w0 || 0, h: o.ph || o.h || 0 })
    } catch (e2) {}
  }
  o.x = x
  o.y = y
}

function tickFx(t) {
  const u = screen.ui
  for (const side of ['e', 'p']) {
    const f = B.fx[side]
    const base = side === 'e' ? ENEMY_POS : PLAYER_POS
    const toward = side === 'e' ? -1 : 1 // the direction of the other creature
    let dx = 0
    let dy = 0
    let gone = !f.vis
    const lt = t - f.lunge
    if (lt < LUNGE_MS) {
      dx += toward * 20 * Math.sin((Math.PI * lt) / LUNGE_MS)
      dy -= toward * 8 * Math.sin((Math.PI * lt) / LUNGE_MS)
    }
    const st2 = t - f.shake
    if (st2 < SHAKE_MS) dx += Math.sin(st2 / 20) * 8 * (1 - st2 / SHAKE_MS)
    if (f.drop) {
      const k = Math.min(1, (t - f.drop) / DROP_MS)
      dy += k * k * 70
      if (k >= 1) gone = true
    }
    const et = t - f.enter
    if (et < ENTER_MS) {
      const k = 1 - et / ENTER_MS
      dx -= toward * k * k * 230
    }
    // party-member visibility is handled by refreshPlayer(), not every tick
    const img = side === 'e' ? u.eImg : u.pImgs[B.showIdx]
    setPos(img, base.x + dx, base.y + dy)
    const blinkOff = B.blink && B.blink.side === side && B.blink.n > 0 && Math.floor(B.blink.n / 2) % 2 === 1
    setVisible(img, !gone && !blinkOff)
    // damage number: rises 30 px and disappears
    const pt = t - f.pop
    const pop = u.pop[side]
    if (pt < POP_MS) {
      setPos(pop, pop.bx, pop.by - 30 * (pt / POP_MS))
      setVisible(pop, true)
    } else setVisible(pop, false)
  }
  if (B.blink) {
    B.blink.n--
    if (B.blink.n <= 0) B.blink = null
  }
  const fl = t - B.fx.flash < 140
  if (fl) setRect(u.flash, { color: B.fx.flashColor })
  setVisible(u.flash, fl)
}

function buildBattle() {
  const u = screen.ui
  const e = B.enemy
  const es = SPECIES[e.sp]
  // a full-screen tint above the background, flashed on big hits
  u.flash = mkRect(0, 0, W, H, BG, 0)
  setVisible(u.flash, false)
  // enemy panel
  mkArt(26, 32, 'pnl_info')
  drawElDots(40, 46, es, 10)
  const enX = es.el2 ? 66 : 56
  const enW = 160 - enX
  mkTextS(enX, 36, enW, 30, battleNameSize(), WHITE, align.LEFT, es.name)
  mkText(164, 36, 48, 30, 16, LILAC, align.RIGHT, 'Lv ' + e.lv)
  u.eBar = mkBar(40, 70, 168, 12, GREEN)
  mkText(40, 86, 168, 20, 14, ELEMENTS[es.el].color, align.LEFT, elName(es))
  u.eHint = mkText(40, 86, 168, 20, 14, DIM, align.RIGHT, 'tap: stats')
  addTap(26, 32, 196, 78, openStats)
  u.eImg = mkImg(ENEMY_POS.x, ENEMY_POS.y, 'mon/' + e.sp + '.png')
  // player
  // one picture per party member, made once: swapping only shows / hides them.
  // (Changing an image's picture while it is hidden did not redraw on the watch.)
  u.pImgs = st.party.map((id) => {
    const im = mkImg(PLAYER_POS.x, PLAYER_POS.y, 'mon/' + monById(id).sp + '_b.png')
    setVisible(im, false)
    return im
  })
  mkArt(172, 178, 'pnl_info')
  u.pDots = [mkRect(186, 190, 10, 10, WHITE, 5), mkRect(199, 190, 10, 10, WHITE, 5)]
  setVisible(u.pDots[1], false)
  u.pName = mkTextS(214, 180, 84, 30, 22, WHITE, align.LEFT, '')
  u.pLv = mkText(312, 180, 46, 30, 16, LILAC, align.RIGHT, '')
  u.pBar = mkBar(186, 216, 168, 12, GREEN)
  u.pHp = mkText(186, 230, 168, 22, 16, LILAC, align.RIGHT, '')
  // who moves first this turn (from both speeds; GUARD always goes first)
  u.order = mkText(186, 230, 100, 22, 16, GREEN, align.LEFT, '')
  // tap your own panel (or creature) for its moves; the enemy panel stays the stats compare
  addTap(172, 178, 196, 78, openBattleMoves)
  addTap(PLAYER_POS.x, PLAYER_POS.y, 128, 112, openBattleMoves)
  // message
  mkArt(18, 260, 'pnl_msg')
  u.msg = mkText(26, 260, W - 52, 42, 19, WHITE, align.CENTER_H, '')
  // moves: the button colour is the move's element
  u.moves = [0, 1, 2].map((i) => {
    const x = 24 + i * 116
    const b = mkArtButton(x, 304, 'btn_move_none', () => act('move', b.mv), { label: '', labelY: 4, labelH: 28, size: 18, offKey: 'btn_move_off' })
    b.tag = mkText(x, 331, 110, 20, 14, GOLD, align.CENTER_H, '')
    return b
  })
  u.catchBtn = mkArtButton(36, 368, 'btn_catch', tryCatch, { badge: true })
  u.catchBtn.offFn = () => toast(B.busy ? '...' : 'No charms left: walk to find more', GOLD)
  u.swapBtn = mkArtButton(144, 368, 'btn_swap', openSwap)
  u.runBtn = mkArtButton(250, 368, 'btn_run', run)
  // floating damage numbers, above the sprites and panels
  const mkPop = (x, y) => {
    const o = mkText(x, y, 120, 40, 32, WHITE, align.CENTER_H, '')
    o.x = o.bx = x
    o.y = o.by = y
    setVisible(o, false)
    return o
  }
  u.pop = { e: mkPop(ENEMY_POS.x + 4, ENEMY_POS.y + 30), p: mkPop(PLAYER_POS.x - 4, PLAYER_POS.y + 20) }
  buildStatsOverlay()
  buildSwapOverlay()
  buildMoveInfoOverlay()
  // both creatures slide in when the battle starts
  if (!B.entered) {
    B.entered = true
    B.fx.e.enter = B.fx.p.enter = now()
  }
  refreshPlayer()
  tickFx(now())
  if (!B.busy && !B.queue.length && !B.over) setText(u.msg, 'What will ' + SPECIES[activeMon().sp].name + ' do?')
  updateBattle()
}

function refreshPlayer() {
  const u = screen.ui
  if (screen.name !== 'battle') return
  // only the active party member is drawn; B.showIdx changes only on a swap
  u.pImgs.forEach((im, i) => setVisible(im, i === B.showIdx))
  const m = shownMon()
  const s = SPECIES[m.sp]
  setElDots(u.pDots, s)
  const pnX = elementsOf(s).length > 1 ? 214 : 202
  fitName(u.pName, s.name, pnX, 308 - pnX, battleNameSize(), battleNameSize())
  setText(u.pLv, 'Lv ' + m.lv)
  const mvs = movesOf(m)
  const es = SPECIES[B.enemy.sp]
  u.moves.forEach((b, i) => {
    const id = mvs[i]
    b.mv = id
    if (!id) {
      setArtButton(b, false, 'btn_move_none')
      setText(b.txt, '-')
      setText(b.tag, '')
      return
    }
    const mv = MOVES[id]
    setArtButton(b, b.on, 'btn_move_' + (mv.el || 'none'))
    setText(b.txt, mv.name)
    const eff = mv.kind === 'hit' ? effectiveness(mv.el, es.el, es.el2) : 1
    setText(b.tag, mv.kind === 'guard' ? 'BLOCK' : mv.kind === 'heal' ? 'HEAL' : mv.kind === 'status' ? STATUS[mv.status].label : eff > 1 ? 'STRONG' : eff < 1 ? 'WEAK' : 'POW ' + mv.pow)
    setTextColor(b.tag, eff > 1 ? 0x9cff8a : eff < 1 ? 0xffa0a0 : mv.kind === 'hit' ? 0xe0dcff : 0xa8e0ff)
  })
}

// ---------- stats comparison (tap a panel in battle) ----------
// Your creature's numbers are always shown; a wild one's only once you have
// caught that species (otherwise "?").
const STAT_ROWS = [['HP', 'hp'], ['ATK', 'atk'], ['DEF', 'def'], ['SPD', 'spd']]

function buildStatsOverlay() {
  const u = screen.ui
  const o = (u.stats = { ws: [], open: false })
  const add = (w) => {
    o.ws.push(w)
    return w
  }
  add(mkRect(0, 0, W, H, INK, 0))
  add(mkArt(20, 20, 'pnl_big'))
  add(mkArtC(18, 't_stats'))
  o.col = [30, 235].map((x) => ({
    who: add(mkText(x, 56, 125, 20, 14, DIM, align.CENTER_H, '')),
    name: add(mkTextS(x, 76, 125, 28, 20, WHITE, align.CENTER_H, '')),
    dots: [add(mkRect(x + 10, 110, 8, 8, WHITE, 4)), add(mkRect(x + 21, 110, 8, 8, WHITE, 4))],
    el: add(mkText(x + 32, 104, 93, 22, 14, WHITE, align.LEFT, '')),
    vals: STAT_ROWS.map((r, i) => add(mkTextS(x, 136 + i * 40, 125, 34, 24, WHITE, align.CENTER_H, ''))),
    mood: add(mkText(x, 298, 125, 24, 15, DIM, align.CENTER_H, ''))
  }))
  STAT_ROWS.forEach((r, i) => add(mkText(155, 136 + i * 40, 80, 34, 16, DIM, align.CENTER_H, r[0])))
  o.note = add(mkText(36, 326, W - 72, 46, 15, DIM, align.CENTER_H, ''))
  add(mkText(40, 380, W - 80, 30, 15, DIM, align.CENTER_H, 'tap anywhere to close'))
  o.ws.forEach((w) => setVisible(w, false))
}

function moodText(m) {
  if (m.full < HUNGRY_BELOW) return ['HUNGRY -10%', ORANGE]
  if (m.joy >= HAPPY_FROM) return ['HAPPY +10%', PINK]
  return ['mood: normal', DIM]
}

function wildCatchText(e) {
  if (e.boss) return ['NO CATCH', RED]
  const lo = pct(catchChance(e, 0))
  const hi = pct(catchChance(e, CATCH_PERFECT))
  return ['CATCH ' + (lo === hi ? hi : lo + '-' + hi), GOLD]
}

// tap your own side in battle: move list with details (same popup as the detail screen)
function openBattleMoves() {
  if (B.busy || B.over || B.queue.length) return
  openMoveInfo(activeMon())
}

function openStats() {
  const o = screen.ui.stats
  if (!o || B.busy) return
  // show first, then fill in: a hidden widget may not redraw its new content
  o.ws.forEach((w) => setVisible(w, true))
  o.open = true
  const mons = [activeMon(), B.enemy]
  const known = !!st.caught[B.enemy.sp]
  const stats = mons.map((m) => statsOf(m))
  mons.forEach((m, c) => {
    const col = o.col[c]
    const s = SPECIES[m.sp]
    setText(col.who, c === 0 ? 'YOURS' : 'WILD')
    setText(col.name, s.name)
    setElDots(col.dots, s)
    const two = !!s.el2
    setPos(col.el, 30 + (c === 0 ? 0 : 205) + (two ? 32 : 21), 104, true)
    setText(col.el, elName(s) + '  Lv ' + m.lv)
    setTextColor(col.el, ELEMENTS[s.el].color)
    STAT_ROWS.forEach((r, i) => {
      const hidden = c === 1 && !known
      const v = r[1] === 'hp' ? hpShown(m.hp) + '/' + stats[c].hp : String(stats[c][r[1]])
      setText(col.vals[i], hidden ? '?' : v)
      // the better number of each pair is green (only when both are known)
      const mine = stats[c][r[1]]
      const theirs = stats[1 - c][r[1]]
      setTextColor(col.vals[i], !hidden && known && mine > theirs ? GREEN : hidden ? DIM : WHITE)
    })
    const md = c === 0 ? moodText(m) : wildCatchText(m)
    setText(col.mood, md[0])
    setTextColor(col.mood, md[1])
  })
  setText(o.note, known ? 'HP compares max HP. Green = better.' : 'Catch a ' + SPECIES[B.enemy.sp].name + ' to see its stats.')
}

function closeStats() {
  const o = screen.ui.stats
  o.ws.forEach((w) => setVisible(w, false))
  o.open = false
}

// ---------- move details overlay (detail screen and battle) ----------
function statusEffectText(kind) {
  if (kind === 'burn') return '-' + pct(BURN_DMG) + ' HP after each move'
  if (kind === 'freeze') return 'skips ' + FREEZE_TURNS + (FREEZE_TURNS === 1 ? ' turn' : ' turns')
  return 'skips ' + SLEEP_TURNS[0] + '-' + SLEEP_TURNS[1] + ' turns'
}

// why a status would not stick on the battle foe, or '' if it can
function statusBlockText(kind, foe) {
  if (!foe) return ''
  if (B.status.e) return 'ALREADY AFFECTED'
  const els = elementsOf(SPECIES[foe.sp])
  if (kind === 'burn' && els.indexOf('fire') >= 0) return 'IMMUNE (FIRE)'
  if (kind === 'freeze' && els.indexOf('ice') >= 0) return 'IMMUNE (ICE)'
  return ''
}

// normal (non-crit) damage range of an attack against `foe` in the current weather
function damageRangeText(me, foe, mv) {
  const a = statsOf(me)
  const d = statsOf(foe)
  const fs = SPECIES[foe.sp]
  const eff = effectiveness(mv.el, fs.el, fs.el2)
  const stab = mv.el && elementsOf(SPECIES[me.sp]).indexOf(mv.el) >= 0 ? SAME_ELEMENT_BONUS : 1
  const base = (((2 * me.lv) / 5 + 2) * mv.pow * (a.atk / d.def)) / 50 + 2
  const total = base * eff * stab * weatherMult(mv.el)
  const lo = Math.max(1, Math.round(total * 0.85))
  const hi = Math.max(1, Math.round(total))
  return '~' + lo + (hi > lo ? '-' + hi : '') + ' dmg'
}

// three lines per move: base stats, battle context (or own-element bonus), status notes
function moveDetailLines(id, m, foe) {
  const mv = MOVES[id]
  const el = mv.el ? ELEMENTS[mv.el].name : 'NORMAL'
  const acc = (mv.acc || 100) + '%'
  const out = { l1: '', l2: '', l3: '', c2: LILAC, c3: LILAC }
  if (mv.kind === 'heal') {
    const frac = mv.heal || REST_HEAL
    out.l1 = 'HEAL ' + pct(frac) + ' HP  (+' + Math.ceil(maxHp(m) * frac) + ' HP)'
    return out
  }
  if (mv.kind === 'guard') {
    out.l1 = 'BLOCK ' + pct(1 - GUARD_TAKEN) + ' DAMAGE'
    out.l2 = mv.prio ? 'GOES FIRST' : ''
    out.c2 = BLUE
    return out
  }
  if (mv.kind === 'status') {
    out.l1 = el + '  ' + STATUS[mv.status].label + '  ACC ' + acc
    const blocked = statusBlockText(mv.status, foe)
    if (blocked) {
      out.l3 = blocked
      out.c3 = ORANGE
    } else {
      out.l3 = STATUS[mv.status].label + ': ' + statusEffectText(mv.status)
      out.c3 = STATUS[mv.status].color
    }
    return out
  }
  // attack: element, power and accuracy, then effectiveness + damage + same-element bonus
  out.l1 = el + '  POW ' + mv.pow + '  ACC ' + acc
  const tags = []
  if (foe) {
    const fs = SPECIES[foe.sp]
    const eff = effectiveness(mv.el, fs.el, fs.el2)
    tags.push(eff > 1 ? 'STRONG x' + SUPER_MULT : eff < 1 ? 'WEAK x' + WEAK_MULT : 'NORMAL')
    tags.push(damageRangeText(m, foe, mv))
    out.c2 = eff > 1 ? GREEN : eff < 1 ? ORANGE : LILAC
  }
  const same = mv.el && elementsOf(SPECIES[m.sp]).indexOf(mv.el) >= 0
  if (same) tags.push('SAME +' + pct(SAME_ELEMENT_BONUS - 1))
  out.l2 = tags.join('  ')
  if (mv.status) {
    const chance = Math.round((mv.chance || 0) * 100) + '%'
    const blocked = statusBlockText(mv.status, foe)
    if (blocked) {
      out.l3 = STATUS[mv.status].label + ' ' + chance + ': ' + blocked
      out.c3 = ORANGE
    } else {
      out.l3 = STATUS[mv.status].label + ' ' + chance + ': ' + statusEffectText(mv.status)
      out.c3 = STATUS[mv.status].color
    }
  }
  return out
}

function buildMoveInfoOverlay() {
  const u = screen.ui
  const o = (u.moveInfo = { ws: [], open: false, rows: [] })
  const add = (w) => {
    o.ws.push(w)
    return w
  }
  add(mkRect(0, 0, W, H, INK, 0))
  add(mkArt(20, 20, 'pnl_big'))
  add(mkTextS(30, 32, W - 60, 34, 28, GOLD, align.CENTER_H, 'MOVES'))
  o.sub = add(mkTextS(30, 68, W - 60, 22, 14, LILAC, align.CENTER_H, ''))
  for (let i = 0; i < 3; i++) {
    const y = 96 + i * 88
    const row = {}
    row.dot = add(mkRect(38, y + 8, 10, 10, WHITE, 5))
    row.name = add(mkTextS(56, y, 300, 26, 22, WHITE, align.LEFT, ''))
    row.info = add(mkTextS(56, y + 26, 304, 18, 13, LILAC, align.LEFT, ''))
    row.extra = add(mkTextS(56, y + 43, 304, 18, 13, LILAC, align.LEFT, ''))
    row.note = add(mkTextS(56, y + 60, 304, 18, 13, LILAC, align.LEFT, ''))
    o.rows.push(row)
  }
  o.hint = add(mkText(40, 388, W - 80, 24, 14, DIM, align.CENTER_H, 'tap anywhere to close'))
  o.ws.forEach((w) => setVisible(w, false))
}

function openMoveInfo(m) {
  const o = screen.ui.moveInfo
  if (!o || o.open) return
  const ids = movesOf(m)
  const foe = screen.name === 'battle' && B.enemy ? B.enemy : null
  setText(o.sub, SPECIES[m.sp].name + '  Lv ' + m.lv)
  // show first, then fill in (as the stats and swap panels do)
  o.ws.forEach((w) => setVisible(w, true))
  o.open = true
  for (let i = 0; i < o.rows.length; i++) {
    const row = o.rows[i]
    const id = ids[i]
    if (!id) {
      setVisible(row.dot, false)
      setText(row.name, '')
      setText(row.info, '')
      setText(row.extra, '')
      setText(row.note, '')
      continue
    }
    const mv = MOVES[id]
    const lines = moveDetailLines(id, m, foe)
    setRect(row.dot, { color: mv.el ? ELEMENTS[mv.el].color : DIM })
    setVisible(row.dot, true)
    setText(row.name, mv.name)
    setText(row.info, lines.l1)
    setText(row.extra, lines.l2)
    setText(row.note, lines.l3)
    setTextColor(row.info, LILAC)
    setTextColor(row.extra, lines.c2)
    setTextColor(row.note, lines.c3)
  }
}

function closeMoveInfo() {
  const o = screen.ui.moveInfo
  if (!o) return
  o.ws.forEach((w) => setVisible(w, false))
  o.open = false
}

// ---------- swap overlay: the two benched mates, in the same row style as TEAM ----------
function buildSwapOverlay() {
  const u = screen.ui
  const o = (u.swapMenu = { ws: [], open: false, rows: [], choices: [] })
  const add = (w) => {
    o.ws.push(w)
    return w
  }
  add(mkRect(0, 0, W, H, INK, 0))
  add(mkArt(20, 20, 'pnl_big'))
  add(mkArtC(18, 't_swap'))
  for (let i = 0; i < PARTY_MAX - 1; i++) {
    const y = 92 + i * 96
    const row = { y }
    const first = o.ws.length
    add(mkArt(32, y, 'pnl_row'))
    row.img = add(mkImg(40, y + 4, 'mon/' + STARTERS[0] + '_s.png'))
    row.dots = [add(mkRect(252, y + 44, 10, 10, WHITE, 5)), add(mkRect(265, y + 44, 10, 10, WHITE, 5))]
    row.name = add(mkTextS(108, y + 6, 142, 30, 21, WHITE, align.LEFT, ''))
    row.lv = add(mkText(254, y + 6, 100, 30, 18, LILAC, align.RIGHT, ''))
    row.bar = mkBar(108, y + 44, 136, 10, GREEN)
    add(row.bar.bg)
    add(row.bar.fill)
    row.hp = add(mkText(280, y + 36, 74, 26, 15, LILAC, align.RIGHT, ''))
    row.ws = o.ws.slice(first)
    o.rows.push(row)
  }
  add(mkText(40, 336, W - 80, 30, 16, DIM, align.CENTER_H, 'tap a Wristling  ·  outside to cancel'))
  o.ws.forEach((w) => setVisible(w, false))
}

function openSwap() {
  if (B.busy || B.over || B.queue.length) return
  const choices = []
  for (let i = 0; i < st.party.length; i++) {
    if (i === B.pIdx) continue
    const m = monById(st.party[i])
    if (m && canFight(m)) choices.push(i)
  }
  if (!choices.length) return
  const o = screen.ui.swapMenu
  o.choices = choices
  // show first, then fill in: a hidden widget may not redraw its new content
  o.ws.forEach((w) => setVisible(w, true))
  o.open = true
  choices.forEach((idx, i) => {
    const r = o.rows[i]
    const m = monById(st.party[idx])
    const s = SPECIES[m.sp]
    const mx = maxHp(m)
    setSrc(r.img, 'mon/' + m.sp + '_s.png')
    setElDots(r.dots, s)
    setText(r.name, s.name)
    setText(r.lv, 'Lv ' + m.lv)
    setBar(r.bar, m.hp / mx, hpColor(m.hp / mx))
    setText(r.hp, hpShown(m.hp) + '/' + mx)
  })
  // rows nobody fills (only one other Wristling can fight) stay hidden
  for (let i = choices.length; i < o.rows.length; i++) o.rows[i].ws.forEach((w) => setVisible(w, false))
}

function closeSwap() {
  const o = screen.ui.swapMenu
  o.ws.forEach((w) => setVisible(w, false))
  o.open = false
}

function updateBattle() {
  const u = screen.ui
  const m = shownMon()
  const e = B.enemy
  const pm = maxHp(m)
  const em = maxHp(e)
  setBar(u.pBar, B.shown.p / pm, hpColor(B.shown.p / pm))
  setBar(u.eBar, B.shown.e / em, hpColor(B.shown.e / em))
  setText(u.pHp, hpShown(B.shown.p) + ' / ' + pm)
  const ps = statsOf(m).spd
  const es = statsOf(e).spd
  const pst = B.status.p
  setText(u.order, pst ? STATUS[pst.kind].label : ps > es ? 'FIRST' : ps < es ? 'SECOND' : 'SAME SPD')
  if (B.needle !== null) {
    const h = heading()
    const ok = h >= 0 && angleGap(h, B.needle) <= NEEDLE_TOLERANCE
    setText(u.eHint, h < 0 ? 'points ' + DIRS[dirIndex(B.needle)] + ' (no compass)' : (ok ? 'facing it! ' : 'face ') + DIRS[dirIndex(B.needle)])
    setTextColor(u.eHint, ok ? GREEN : ORANGE)
  } else {
    const est = B.status.e
    // a two-element name is long: then the hint makes room
    setText(u.eHint, est ? STATUS[est.kind].label : SPECIES[e.sp].el2 ? '' : 'tap: stats')
    setTextColor(u.eHint, est ? STATUS[est.kind].color : DIM)
  }
  setTextColor(u.order, pst ? STATUS[pst.kind].color : ps > es ? GREEN : ps < es ? ORANGE : DIM)
  const free = !B.busy && !B.over
  u.moves.forEach((b) => setArtButton(b, free && !!b.mv))
  setArtButton(u.catchBtn, free && st.charms > 0)
  setBadge(u.catchBtn, st.charms)
  setArtButton(u.swapBtn, free && nextHealthy(B.pIdx) >= 0)
  setArtButton(u.runBtn, free)
}

function tickBattle(t) {
  let dirty = false
  // effects scheduled a moment after a message (the hit lands after the lunge)
  if (B.later.length) {
    const due = B.later.filter((l) => t >= l.at)
    B.later = B.later.filter((l) => t < l.at)
    for (const l of due) l.fn()
    if (screen.name !== 'battle') return
    dirty = true
  }
  // play the queued messages one by one
  if (t >= B.until && !B.later.length) {
    if (B.queue.length) {
      const q = B.queue.shift()
      B.busy = true
      if (q.fn) q.fn()
      if (screen.name !== 'battle') return
      if (q.text) setText(screen.ui.msg, q.text)
      B.until = t + q.ms
      dirty = true
    } else if (B.busy) {
      B.busy = false
      setText(screen.ui.msg, 'What will ' + SPECIES[activeMon().sp].name + ' do?')
      dirty = true
    }
  }
  // HP bars slide toward their new value
  for (const k of ['p', 'e']) {
    const d = B.target[k] - B.shown[k]
    if (d !== 0) {
      B.shown[k] = Math.abs(d) < 0.5 ? B.target[k] : B.shown[k] + d * 0.25
      dirty = true
    }
  }
  tickFx(t)
  // compass creatures need a live heading; otherwise only redraw on a change
  if (dirty || B.needle !== null) updateBattle()
}

function aiMove(e, foe) {
  const mvs = movesOf(e)
  const mx = maxHp(e)
  // healing moves have different IDs (Breather, Long Nap): match by kind
  const healMv = mvs.find((id) => MOVES[id].kind === 'heal')
  if (healMv && e.hp < mx * AI_REST_BELOW && B.rests.e < RESTS_PER_BATTLE && Math.random() < 0.6) return healMv
  if (mvs.indexOf('guard') >= 0 && Math.random() < 0.12) return 'guard'
  const sMv = mvs.find((id) => MOVES[id].kind === 'status')
  if (sMv && canGetStatus(foe, MOVES[sMv].status, 'p') && Math.random() < 0.3) return sMv
  const hits = mvs.filter((id) => MOVES[id].kind === 'hit')
  if (!hits.length) return mvs[0]
  // young wild ones pick moves more randomly, so early fights are gentler
  if (Math.random() < (e.lv < 8 ? 0.55 : 0.3)) return pick(hits)
  let best = hits[0]
  let bestV = -1
  for (const id of hits) {
    const mv = MOVES[id]
    const v = mv.pow * (mv.acc / 100) * hitMult(mv.el, e, foe)
    if (v > bestV) {
      bestV = v
      best = id
    }
  }
  return best
}

function act(kind, mvId) {
  if (B.busy || B.over || B.queue.length) return
  const e = B.enemy
  B.guard = { p: false, e: false }
  if (kind === 'move') {
    const p = activeMon()
    const eMv = aiMove(e, p)
    const pp = MOVES[mvId].prio || 0
    const ep = MOVES[eMv].prio || 0
    const ps = statsOf(p).spd
    const es = statsOf(e).spd
    const pFirst = pp !== ep ? pp > ep : ps !== es ? ps > es : Math.random() < 0.5
    const order = pFirst ? [['p', mvId], ['e', eMv]] : [['e', eMv], ['p', mvId]]
    for (const o of order) if (!doMove(o[0], o[1])) break
  } else if (kind === 'swap') {
    const next = typeof mvId === 'number' ? mvId : nextHealthy(B.pIdx)
    if (next < 0 || next === B.pIdx) return
    const pick = monById(st.party[next])
    if (!pick || !canFight(pick)) return
    const old = activeMon()
    B.pIdx = next
    B.status.p = null
    const m = activeMon()
    const hp = m.hp
    say('Come back, ' + SPECIES[old.sp].name + '!', () => (B.fx.p.vis = false), 650)
    say('Go, ' + SPECIES[m.sp].name + '!', () => sendIn(next, hp))
    doMove('e', aiMove(e, m))
  } else if (kind === 'enemy') {
    doMove('e', aiMove(e, activeMon()))
  }
  needleTurn()
  save()
}

// compass creatures: if you were not facing where it points, it may get away; then it turns
function needleTurn() {
  const e = B.enemy
  if (B.needle === null || B.over || e.hp < 1) return
  const name = SPECIES[e.sp].name
  if (!facing(B.needle, NEEDLE_TOLERANCE)) {
    if (Math.random() < NEEDLE_FLEE) {
      B.over = true
      say(name + ' ' + (SPECIES[e.sp].flee || 'swam away') + '! Face where it points', () => (B.fx.e.vis = false), 1200)
      say('', () => home(), 0)
      return
    }
    say(name + ' wriggles... face it!', null, 750)
  }
  let next = B.needle
  while (next === B.needle) next = randInt(0, 7) * 45
  B.needle = next
  say(name + ' now points ' + DIR_WORDS[dirIndex(next)] + '!', null, 1000)
}

// one creature uses one move, then a burn may hurt it. Returns false when someone was worn out.
function doMove(side, mvId) {
  return doMoveOnly(side, mvId) && burnTick(side)
}

function doMoveOnly(side, mvId) {
  const me = side === 'p' ? activeMon() : B.enemy
  const foe = side === 'p' ? B.enemy : activeMon()
  const other = side === 'p' ? 'e' : 'p'
  if (me.hp < 1 || foe.hp < 1) return false
  const mv = MOVES[mvId]
  const who = (side === 'e' ? 'Wild ' : '') + SPECIES[me.sp].name
  // asleep or frozen: this turn is skipped
  const stt = B.status[side]
  if (stt && stt.kind !== 'burn' && stt.turns > 0) {
    stt.turns--
    const k = STATUS[stt.kind]
    say(who + (stt.kind === 'sleep' ? ' is fast asleep...' : ' is frozen and can\'t move!'), () => popText(side, k.label, k.color), 800)
    if (stt.turns <= 0) {
      B.status[side] = null
      say(who + k.end, null, 650)
    }
    return true
  }
  if (mv.kind === 'status') {
    say(who + ' chose ' + mv.name + '!', () => (B.fx[side].lunge = now()))
    if (Math.random() * 100 >= mv.acc || !canGetStatus(foe, mv.status, other)) say('...but nothing happened.', null, 650)
    else applyStatus(other, foe, mv.status)
    return true
  }
  if (mv.kind === 'guard') {
    B.guard[side] = true
    say(who + ' chose Guard!', () => popText(side, 'GUARD', BLUE))
    return true
  }
  if (mv.kind === 'heal') {
    if (B.rests[side] >= RESTS_PER_BATTLE) {
      say(who + ' is too restless to use ' + mv.name)
      return true
    }
    B.rests[side]++
    const mx = maxHp(me)
    const before = me.hp
    me.hp = Math.min(mx, me.hp + Math.ceil(mx * (mv.heal || REST_HEAL)))
    const v = me.hp
    say(who + ' chose ' + mv.name + '!')
    say(who + ' feels better', () => {
      B.target[side] = v
      popText(side, '+' + Math.round(v - before), GREEN)
    }, 700)
    return true
  }
  if (Math.random() * 100 >= mv.acc) {
    say(who + ' chose ' + mv.name + '!', () => {
      B.fx[side].lunge = now()
      later(HIT_DELAY_MS, () => popText(other, 'MISS', DIM))
    })
    say('...but it missed!', null, 650)
    return true
  }
  const a = statsOf(me)
  const d = statsOf(foe)
  const fs = SPECIES[foe.sp]
  const eff = effectiveness(mv.el, fs.el, fs.el2)
  const stab = mv.el && elementsOf(SPECIES[me.sp]).indexOf(mv.el) >= 0 ? SAME_ELEMENT_BONUS : 1
  const crit = Math.random() < CRIT_CHANCE ? CRIT_MULT : 1
  let dmg = (((2 * me.lv) / 5 + 2) * mv.pow * (a.atk / d.def)) / 50 + 2
  dmg *= eff * stab * weatherMult(mv.el) * crit * (0.85 + Math.random() * 0.15)
  if (B.guard[other]) dmg *= GUARD_TAKEN
  dmg = Math.max(1, Math.round(dmg))
  foe.hp = Math.max(0, foe.hp - dmg)
  const v = foe.hp
  const big = eff > 1 || crit > 1
  say(who + ' chose ' + mv.name + '!', () => {
    // the attacker lunges; the hit lands a moment later
    B.fx[side].lunge = now()
    later(HIT_DELAY_MS, () => {
      B.target[other] = v
      B.fx[other].shake = now()
      B.blink = { side: other, n: 8 }
      popText(other, '-' + dmg + (crit > 1 ? '!' : ''), crit > 1 ? GOLD : eff > 1 ? ORANGE : eff < 1 ? DIM : WHITE)
      if (big) {
        B.fx.flash = now()
        B.fx.flashColor = crit > 1 ? 0x4a4214 : 0x4a2a12
      }
      buzz(other === 'p' || big ? 'strong' : 'light', 'battle')
    })
  })
  if (B.guard[other]) say('The guard softened the blow', null, 650)
  if (crit > 1) say('A critical hit!', null, 650)
  if (eff > 1) say("It's super effective!", null, 650)
  else if (eff < 1) say("It's not very effective...", null, 650)
  // some moves can also burn or freeze
  if (foe.hp >= 1 && mv.status && Math.random() < (mv.chance || 0) && canGetStatus(foe, mv.status, other)) applyStatus(other, foe, mv.status)
  if (foe.hp < 1) {
    if (other === 'e') enemyFainted()
    else playerFainted()
    return false
  }
  return true
}

function enemyFainted() {
  const e = B.enemy
  B.over = true
  const g = syncGoals()
  if (g) {
    g.wins++
    g.daily.wins++
    g.weekly.wins++
    if (e.boss) g.bossWins++
  }
  say((e.boss ? 'The boss ' : 'Wild ') + SPECIES[e.sp].name + (e.boss ? ' is beaten!' : ' is worn out!'), () => {
    B.fx.e.drop = now()
    buzz('mid', 'battle')
  })
  // a streak legend that faints flies off until tomorrow
  let note = ''
  if (SPECIES[e.sp].legend === 'streak') {
    st.legendRest = dayKey(now())
    note = SPECIES[e.sp].name + ' flew off... back tomorrow.'
  }
  const drops = []
  if (e.boss) {
    const r = bossReward(e.lv)
    st.bossWon = weekKey(now())
    st.charms += r.charms
    st.berries.gold += r.gold
    addGold(r.coins)
    if (r.egg) giveEgg()
    if (r.charms) drops.push('+' + r.charms + ' charm' + (r.charms > 1 ? 's' : ''))
    if (r.gold) drops.push('+' + r.gold + ' gold berries')
    if (r.coins) drops.push('+' + r.coins + ' gold')
    if (r.egg) drops.push('+egg')
  } else {
    const coins = randInt(WIN_GOLD_MIN, WIN_GOLD_MAX)
    addGold(coins)
    drops.push('+' + coins + ' gold')
  }
  const xp = Math.round((8 + e.lv * 6) * (SPECIES[e.sp].rare || e.boss ? 1.5 : 1) * (e.boss ? 2 : 1))
  const p = activeMon()
  p.joy = clamp(p.joy + 3, 0, 100)
  const xpLines = []
  const addXpLine = (m, amount) => {
    const beforeLv = m.lv
    const msgs = gainXp(m, amount)
    const name = SPECIES[m.sp].name
    const lvUp = m.lv > beforeLv ? '  Lv ' + beforeLv + '->' + m.lv : ''
    const learned = msgs.filter((x) => x.indexOf(' learned ') >= 0).map((x) => x.split(' learned ')[1].replace('!', ''))
    let line = name + '  +' + amount + ' XP' + lvUp
    if (learned.length) line += '  (' + learned.join(', ') + ')'
    xpLines.push(line)
  }
  addXpLine(p, xp)
  for (const m of partyMons()) {
    if (m === p || !canFight(m)) continue
    addXpLine(m, Math.floor(xp / 2))
  }
  if (Math.random() < BERRY_DROP) {
    const b = Math.random() < 0.15 ? 'gold' : pick(['red', 'blue', 'green'])
    st.berries[b]++
    drops.push('+' + BERRIES.find((x) => x.id === b).name)
  }
  if (Math.random() < CHARM_DROP) {
    st.charms++
    drops.push('+1 charm')
  }
  const summary = {
    title: e.boss ? 'BOSS BEATEN!' : 'VICTORY!',
    enemy: (e.boss ? 'Boss ' : 'Wild ') + SPECIES[e.sp].name + '  Lv ' + e.lv,
    img: 'mon/' + e.sp + '.png',
    xpLines,
    drops,
    note
  }
  say('', () => goto('win', summary), 0)
}

// the next party member slides in
function sendIn(idx, hp) {
  B.showIdx = idx
  B.shown.p = B.target.p = hp
  B.fx.p = newFx()
  B.fx.p.enter = now()
  refreshPlayer()
}

function playerFainted() {
  const m = activeMon()
  m.hp = 0
  m.ko = true
  say(SPECIES[m.sp].name + ' is worn out!', () => {
    B.fx.p.drop = now()
    buzz('strong', 'battle')
  })
  const next = nextHealthy(B.pIdx)
  if (next >= 0) {
    B.pIdx = next
    B.status.p = null
    const hp = activeMon().hp
    say('Go, ' + SPECIES[activeMon().sp].name + '!', () => sendIn(next, hp))
    return
  }
  B.over = true
  say('Your team is worn out!')
  say('You hurry home to rest.')
  say('', () => home(), 0)
}

function run() {
  if (B.busy || B.over) return
  B.over = true
  say('You got away safely.', null, 700)
  say('', () => home(), 0)
}

function tryCatch() {
  if (B.busy || B.over || st.charms <= 0) return
  if (B.enemy.boss) return toast('A boss cannot be caught', GOLD)
  st.charms--
  goto('catch')
}

// ---------- catching ----------
const CATCH = { phase: 'aim', t0: 0, step: -1, period: 1300, r: RING_MAX, rating: '', ok: false, wob: 0, next: 0 }
const COUNT_STEP_MS = 600 // each beat of the 3-2-1 countdown
const GO_SHOW_MS = 450 // how long GO! stays up once the ring moves
const CATCH_CY = 196

function catchChance(e, bonus) {
  const frac = e.hp / maxHp(e)
  let chance = (CATCH_BASE + (1 - frac) * CATCH_HP + bonus) * RARITY[rarityOf(e.sp)].mult
  if (e.lv > leadMon().lv + CATCH_OVERLEVEL) chance -= CATCH_OVERLEVEL_PENALTY
  return clamp(chance, 0.05, CATCH_MAX)
}

function buildCatch() {
  const u = screen.ui
  const e = B.enemy
  // a short 3-2-1-GO first, so you can get ready; the ring starts at GO
  CATCH.phase = 'count'
  CATCH.t0 = now()
  CATCH.step = -1
  mkArtC(6, 't_catch')
  mkTextS(20, 56, W - 40, 26, 18, LILAC, align.CENTER_H, 'Tap when the rings meet')
  // how hard this one is: its rarity, and the ring speed that goes with it
  const rar = rarityOf(e.sp)
  CATCH.period = RARITY[rar].ringMs
  mkTextS(20, 80, W - 40, 22, 16, RARITY_COLOR[rar], align.CENTER_H, RARITY[rar].name)
  u.target = mkRing(CX - RING_TARGET, CATCH_CY - RING_TARGET, RING_TARGET * 2, RING_TARGET * 2, GOLD, RING_TARGET, 4)
  u.img = mkImg(CX - 64, CATCH_CY - 70, 'mon/' + e.sp + '.png')
  u.charm = mkImg(CX - 36, CATCH_CY - 36, 'item/charm_l.png')
  setVisible(u.charm, false)
  u.ring = mkRing(CX - RING_MAX, CATCH_CY - RING_MAX, RING_MAX * 2, RING_MAX * 2, WHITE, RING_MAX, 5)
  // the result words are pictures; one is shown at a time
  u.rate = {}
  for (const k of ['perfect', 'good', 'miss', 'gotcha', 'free']) {
    u.rate[k] = mkArtC(318, 't_' + k)
    setVisible(u.rate[k], false)
  }
  // countdown pictures over the creature: 3, 2, 1, GO!
  u.count = ['t_count3', 't_count2', 't_count1', 't_go'].map((k) => {
    const im = mkArt(Math.round(CX - artSize(k)[0] / 2), Math.round(CATCH_CY - artSize(k)[1] / 2), k)
    setVisible(im, false)
    return im
  })
  const frac = e.hp / maxHp(e)
  u.info = mkTextS(20, 368, W - 40, 30, 18, LILAC, align.CENTER_H, 'HP ' + Math.round(frac * 100) + '%   charms left ' + st.charms)
  const lo = pct(catchChance(e, 0))
  const hi = pct(catchChance(e, CATCH_PERFECT))
  mkTextS(20, 400, W - 40, 26, 16, GOLD, align.CENTER_H, 'Odds: ' + (lo === hi ? hi : lo + ' - ' + hi))
  screen.instant = true
  addTap(0, 0, W, H, catchTap)
}

function showRating(k) {
  const r = screen.ui.rate
  for (const key in r) setVisible(r[key], key === k)
}

function catchTap() {
  if (CATCH.phase !== 'aim') return
  const d = Math.abs(CATCH.r - RING_TARGET)
  CATCH.rating = d <= PERFECT_PX ? 'perfect' : d <= GOOD_PX ? 'good' : 'miss'
  const bonus = d <= PERFECT_PX ? CATCH_PERFECT : d <= GOOD_PX ? CATCH_GOOD : 0
  CATCH.ok = Math.random() < catchChance(B.enemy, bonus)
  CATCH.phase = 'wobble'
  CATCH.wob = 0
  CATCH.next = now() + 500
  const u = screen.ui
  showRating(CATCH.rating)
  setVisible(u.count[3], false)
  setVisible(u.ring, false)
  setVisible(u.img, false)
  setVisible(u.charm, true)
  buzz('light', 'catch')
}

function tickCatch(t) {
  const u = screen.ui
  if (CATCH.phase === 'count') {
    // 3, 2, 1 (one beat each, with a tap on the wrist), then GO and the ring starts
    const step = Math.floor((t - CATCH.t0) / COUNT_STEP_MS)
    if (step !== CATCH.step) {
      CATCH.step = step
      u.count.forEach((im, i) => setVisible(im, i === step))
      if (step < 3) buzz('light', 'catch')
    }
    if (step >= 3) {
      buzz('mid', 'catch')
      CATCH.phase = 'aim'
      CATCH.t0 = t
    }
    return
  }
  if (CATCH.phase === 'aim') {
    // GO! stays up for a moment while the ring starts moving
    if (t - CATCH.t0 > GO_SHOW_MS) setVisible(u.count[3], false)
    const f = ((t - CATCH.t0) % CATCH.period) / CATCH.period
    const r = Math.round(RING_MAX - (RING_MAX - RING_MIN) * f)
    CATCH.r = r
    setRect(u.ring, { x: CX - r, y: CATCH_CY - r, w: r * 2, h: r * 2, radius: r })
    return
  }
  if (t < CATCH.next) return
  if (CATCH.phase === 'wobble') {
    CATCH.wob++
    // the charm wiggles: up to 3 times, a failed catch can break out early
    if (CATCH.wob <= 3) {
      setText(u.info, '.'.repeat(CATCH.wob))
      setRect(u.target, { color: CATCH.wob % 2 ? WHITE : GOLD })
      buzz('light', 'catch')
      CATCH.next = t + 650
      if (!CATCH.ok && CATCH.wob >= 1 + Math.floor(Math.random() * 3)) CATCH.wob = 3
      return
    }
    CATCH.phase = 'done'
    CATCH.next = t + 1500
    const e = B.enemy
    const name = SPECIES[e.sp].name
    if (CATCH.ok) {
      buzz('strong', 'catch')
      showRating('gotcha')
      setText(u.info, name + ' was caught!')
    } else {
      setVisible(u.charm, false)
      setVisible(u.img, true)
      showRating('free')
      setText(u.info, '')
    }
    return
  }
  if (CATCH.phase === 'done') {
    CATCH.phase = 'gone'
    if (CATCH.ok) caught()
    else {
      goto('battle')
      act('enemy')
    }
  }
}

function caught() {
  const e = B.enemy
  B.over = true
  const m = newMon(e.sp, e.lv)
  m.hp = Math.max(1, e.hp)
  m.full = 50
  m.joy = 45
  st.mons.push(m)
  const first = !st.caught[e.sp]
  st.caught[e.sp] = true
  st.seen[e.sp] = true
  const g = syncGoals()
  if (g && elementsOf(SPECIES[e.sp]).indexOf('water') >= 0) {
    g.daily.water++
    g.weekly.water++
  }
  let where = 'It is waiting in your team list.'
  if (addToActiveTeam(m.id)) where = 'It joined your party!'
  const p = activeMon()
  const xp = Math.round((8 + e.lv * 6) / 2)
  const msgs = gainXp(p, xp)
  for (const mate of partyMons()) {
    if (mate !== p && mate !== m && canFight(mate)) {
      msgs.push(...gainXp(mate, Math.floor(xp / 2)).filter((x) => x.indexOf(' XP') < 0))
    }
  }
  notices.push({
    title: (first ? 'NEW! ' : '') + SPECIES[e.sp].name,
    text: where + (first ? ' New entry in your book.' : '') + '\n' + msgs.join('\n'),
    img: 'mon/' + e.sp + '.png'
  })
  home()
}

// ---------- evolution ----------
const EVO = { t0: 0, flips: 0, next: 0, done: false }
const EVO_FLIPS = [500, 450, 400, 330, 280, 230, 190, 160, 140, 120, 110, 100]

function buildEvolve(id) {
  const u = screen.ui
  const m = monById(id)
  const from = m.sp
  const to = SPECIES[from].evo
  u.m = m
  u.to = to
  mkArtC(12, 't_evolution')
  mkArt(CX - 90, 74, 'plate180')
  u.a = mkImg(CX - 64, 96, 'mon/' + from + '.png')
  u.b = mkImg(CX - 64, 96, 'mon/' + to + '.png')
  setVisible(u.b, false)
  u.text = mkTextS(24, 268, W - 48, 70, 24, WHITE, align.CENTER_H, 'What? ' + SPECIES[from].name + ' is evolving!')
  u.ok = mkArtButton(95, 358, 'btn_ok', () => home())
  setArtButton(u.ok, false)
  EVO.t0 = now()
  EVO.flips = 0
  EVO.next = EVO.t0 + 900
  EVO.done = false
}

function tickEvolve(t) {
  const u = screen.ui
  if (EVO.done || t < EVO.next) return
  if (EVO.flips < EVO_FLIPS.length) {
    EVO.flips++
    const showB = EVO.flips % 2 === 1
    setVisible(u.a, !showB)
    setVisible(u.b, showB)
    EVO.next = t + EVO_FLIPS[EVO.flips - 1]
    if (EVO.flips % 3 === 0) buzz('light', 'other')
    return
  }
  EVO.done = true
  const m = u.m
  const fromName = SPECIES[m.sp].name
  const ratio = m.hp / maxHp(m)
  m.sp = u.to
  m.hp = Math.round(maxHp(m) * ratio)
  st.seen[m.sp] = true
  st.caught[m.sp] = true
  st.pendingEvo = st.pendingEvo.filter((x) => x !== m.id)
  setVisible(u.a, false)
  setVisible(u.b, true)
  setText(u.text, fromName + ' evolved into ' + SPECIES[m.sp].name + '!')
  setTextColor(u.text, GOLD)
  setArtButton(u.ok, true)
  buzz('strong', 'other')
  const g = syncGoals()
  if (g) g.evolves++
  save()
}

// ---------- notice (one message with a picture) ----------
function buildNotice(n) {
  if (n.img) {
    mkArt(CX - 76, 18, 'plate152')
    mkImg(CX - 64, 30, n.img)
  }
  mkTextS(20, 174, W - 40, 40, 28, GOLD, align.CENTER_H, n.title)
  mkTextS(28, 214, W - 56, 140, fitSize(n.text, W - 56, 140, 19, 13), WHITE, align.CENTER_H, n.text)
  mkArtButton(95, 360, 'btn_ok', () => home())
}

// ---------- post-battle win summary ----------
function buildWin(n) {
  mkTextS(20, 8, W - 40, 36, 30, GOLD, align.CENTER_H, n.title)
  mkTextS(20, 44, W - 40, 24, 16, LILAC, align.CENTER_H, n.enemy)
  if (n.img) {
    mkArt(CX - 70, 70, 'plate140')
    mkImg(CX - 64, 74, n.img)
  }
  const xpLines = (n.xpLines || []).slice(0, 4)
  const drops = (n.drops && n.drops.length) ? n.drops : ['No drops this time']
  let h = 26
  for (const line of xpLines) {
    h += 20
    if (line.indexOf('  (') >= 0) h += 18
  }
  h += 10 + 26 + drops.length * 20
  if (n.note) h += 10 + 20
  let y = 214
  if (h < 140) y = 236
  else if (h < 180) y = 224
  mkText(24, y, W - 48, 22, 15, GOLD, align.CENTER_H, 'XP')
  y += 26
  for (const line of xpLines) {
    const learned = line.indexOf('  (') >= 0
    const main = learned ? line.slice(0, line.indexOf('  (')) : line
    mkTextS(24, y, W - 48, 20, 14, WHITE, align.CENTER_H, main)
    y += 20
    if (learned) {
      mkTextS(24, y, W - 48, 18, 12, 0x8fe6ff, align.CENTER_H, 'learned ' + line.slice(line.indexOf('  (') + 3, -1))
      y += 18
    }
  }
  y += 10
  mkText(24, y, W - 48, 22, 15, GOLD, align.CENTER_H, 'DROPS')
  y += 26
  for (const d of drops) {
    mkTextS(24, y, W - 48, 20, 14, d === 'No drops this time' ? DIM : WHITE, align.CENTER_H, d)
    y += 20
  }
  if (n.note) mkTextS(24, y + 10, W - 48, 20, 13, GOLD, align.CENTER_H, n.note)
  mkText(24, 420, W - 48, 24, 15, LILAC, align.CENTER_H, 'Tap to continue')
  addTap(0, 0, W, H, () => home())
}

// ---------- team ----------
function teamOrder() {
  const inParty = partyMons()
  const rest = st.mons.filter((m) => st.party.indexOf(m.id) < 0).sort((a, b) => b.lv - a.lv)
  return inParty.concat(rest)
}

// one Wristling row, shared by the 3 party slots and the ALL list
function drawTeamRow(m, y, role) {
  const s = SPECIES[m.sp]
  mkArt(28, y, 'pnl_row')
  mkImg(36, y + 4, 'mon/' + m.sp + '_s.png')
  mkTextS(106, y + 6, 132, 28, fitSize(s.name, 128, 28, 20, 14), WHITE, align.LEFT, s.name)
  if (role) mkText(238, y + 7, 46, 26, 12, role === 'LEAD' ? GOLD : LILAC, align.RIGHT, role)
  mkText(286, y + 6, 66, 28, 17, LILAC, align.RIGHT, 'Lv ' + m.lv)
  const bar = mkBar(106, y + 44, 132, 10, GREEN)
  const mx = maxHp(m)
  setBar(bar, m.hp / mx, hpColor(m.hp / mx))
  // element dots, right beside the HP bar (same as the swap menu)
  drawElDots(244, y + 44, s, 10)
  const hungry = m.full < HUNGRY_BELOW
  mkText(270, y + 36, 82, 26, 15, hungry ? ORANGE : LILAC, align.RIGHT, hpShown(m.hp) + '/' + mx)
}

function switchParty(i) {
  if (i === st.teamIdx || i < 0 || i >= 3) return
  syncTeams()
  st.teamIdx = i
  st.party = st.teams[i]
  save()
  goto('team', undefined)
}

function openTeamPicker(slot) {
  if (st.party.length >= PARTY_MAX) return toast('Party is full (3). BENCH one first', GOLD)
  // open the Book filtered to caught Wristlings, in pick-for-team mode
  // remember the Book's own filter: it comes back when the picker is left
  if (!bookFilterBackup) bookFilterBackup = { el: BOOK_FILTER.el, rarity: BOOK_FILTER.rarity, caught: BOOK_FILTER.caught }
  BOOK_FILTER.el = null
  BOOK_FILTER.rarity = null
  BOOK_FILTER.caught = 'caught'
  goto('book', { pick: slot, page: 0 }, 1)
}
let bookFilterBackup = null
function leaveTeamPicker() {
  if (bookFilterBackup) Object.assign(BOOK_FILTER, bookFilterBackup)
  bookFilterBackup = null
  gotoBack('team', undefined)
}

function pickTeamSpecies(id, slot) {
  if (!st.caught[id]) return toast('Catch it first', GOLD)
  if (st.party.length >= PARTY_MAX) return toast('Party is full (3). BENCH one first', GOLD)
  // the Book is per species: add its strongest copy not already in this party
  const copies = st.mons.filter((m) => m.sp === id).sort((a, b) => b.lv - a.lv || b.xp - a.xp || b.joy - a.joy || a.id - b.id)
  if (!copies.length) return toast('No ' + SPECIES[id].name + ' left to add', GOLD)
  const m = copies.find((x) => st.party.indexOf(x.id) < 0)
  if (!m) return toast(SPECIES[id].name + ' is already in this party', GOLD)
  addToActiveTeam(m.id)
  save()
  leaveTeamPicker()
  toast(SPECIES[id].name + ' added to Party ' + (st.teamIdx + 1), GOLD)
}

// Leaving TEAM for the den is only allowed with someone in the active party.
function leaveTeam() {
  if (!st.party.length) {
    toast('Add a Wristling first', GOLD)
    return false
  }
  home()
  return true
}

function detailBackArg(arg) {
  return arg && arg.from === 'list' ? { all: true, page: arg.page || 0 } : undefined
}

function buildTeam(arg) {
  if (arg && typeof arg === 'object' && arg.all) return buildTeamList(arg)
  screen.teamAll = false
  screen.page = 0
  screen.pages = 1
  mkArtC(2, 't_team')
  // Party 1 / 2 / 3: saved teams; the active tab edits st.party
  for (let i = 0; i < 3; i++) {
    const x = 24 + i * 116
    const on = i === st.teamIdx
    mkRect(x, 46, 110, 30, on ? 0x8a5ad8 : 0x2a2350, 15)
    const n = st.teams[i] ? st.teams[i].length : 0
    mkTextS(x, 46, 110, 30, 13, on ? WHITE : LILAC, align.CENTER_H, 'PARTY ' + (i + 1) + ' · ' + n + '/' + PARTY_MAX)
    addTap(x, 44, 110, 34, () => switchParty(i))
  }
  // three fixed slots: filled ones open details, empty ones show a + for the caught Book picker
  for (let i = 0; i < PARTY_MAX; i++) {
    const y = 84 + i * 76
    const m = monById(st.party[i])
    if (m) {
      const slot = st.party.indexOf(m.id)
      drawTeamRow(m, y, slot === 0 ? 'LEAD' : 'PARTY')
      addTap(28, y, W - 56, 72, () => goto('detail', { id: m.id, from: 'team' }, 1))
    } else {
      mkArt(28, y, 'pnl_row')
      // ring and plus share one centre (CX, y + 36); the bars are equal and even-sized
      mkRing(CX - 20, y + 16, 40, 40, 0x8a5ad8, 20, 2)
      mkRect(CX - 9, y + 34, 18, 4, GOLD, 2)
      mkRect(CX - 2, y + 27, 4, 18, GOLD, 2)
      addTap(28, y, W - 56, 72, () => openTeamPicker(i))
    }
  }
  mkTextS(30, 314, W - 60, 28, 15, st.party.length ? LILAC : GOLD, align.CENTER_H, st.party.length ? 'Tap a Wristling for LEAD / BENCH' : 'Tap + to add a Wristling')
  mkArtButton(39, 360, 'btn_back_s', () => leaveTeam())
  mkArtButton(201, 360, 'btn_all', () => goto('team', { all: true, page: 0 }, 1))
}

// the old paged list of every owned Wristling (party first, then bench by level)
function buildTeamList(arg) {
  const list = teamOrder()
  const pages = Math.max(1, Math.ceil(list.length / 3))
  const page = clamp((arg && arg.page) || 0, 0, pages - 1)
  screen.teamAll = true
  screen.page = page
  screen.pages = pages
  mkArtC(2, 't_team')
  mkText(40, 46, W - 80, 20, 15, LILAC, align.CENTER_H, list.length + (list.length === 1 ? ' Wristling' : ' Wristlings'))
  list.slice(page * 3, page * 3 + 3).forEach((m, i) => {
    const y = 70 + i * 80
    const slot = st.party.indexOf(m.id)
    drawTeamRow(m, y, slot === 0 ? 'LEAD' : slot > 0 ? 'PARTY' : '')
    addTap(28, y, W - 56, 72, () => goto('detail', { id: m.id, from: 'list', page }, 1))
  })
  if (pages > 1) {
    mkArtButton(50, 312, 'btn_prev', () => goto('team', { all: true, page: (page + pages - 1) % pages }, -1))
    mkTextS(130, 312, 130, 50, 20, LILAC, align.CENTER_H, page + 1 + ' / ' + pages)
    mkArtButton(260, 312, 'btn_next', () => goto('team', { all: true, page: (page + 1) % pages }, 1))
  } else mkTextS(30, 312, W - 60, 50, 17, LILAC, align.CENTER_H, 'Tap a Wristling for details')
  mkArtButton(95, 368, 'btn_back', () => gotoBack('team', undefined))
}

function buildDetail(arg) {
  const u = screen.ui
  const m = monById(arg.id)
  const s = SPECIES[m.sp]
  const st2 = statsOf(m)
  const el = ELEMENTS[s.el]
  mkArt(CX - 70, 8, 'plate140')
  mkImg(CX - 64, 12, 'mon/' + m.sp + '.png')
  // safe-release lock (exact mirror of RELEASE): prevents accidental release
  u.lockBtn = mkArtButton(36, 16, m.lock ? 'btn_lock_on' : 'btn_lock', () => {
    m.lock = !m.lock
    setArtButton(u.lockBtn, true, m.lock ? 'btn_lock_on' : 'btn_lock')
    if (m.lock) {
      u.relUntil = 0
      setArtButton(u.relBtn, true, 'btn_release')
    }
    save()
    toast(m.lock ? s.name + ' is locked' : s.name + ' is unlocked', m.lock ? GOLD : LILAC)
  })
  // 2-tap RELEASE button, tucked left so the rounded corner doesn't clip it
  u.relBtn = mkArtButton(266, 16, 'btn_release', () => {
    if (m.lock) return toast('Locked: tap LOCK to unlock', GOLD)
    if (st.mons.length <= 1) return toast('Keep at least one Wristling', GOLD)
    if (st.party.length <= 1 && st.party[0] === m.id) return toast('Put another in PARTY first', GOLD)
    const t = now()
    if (!u.relUntil || t > u.relUntil) {
      u.relUntil = t + RESET_CONFIRM_MS
      setArtButton(u.relBtn, true, 'btn_release_sure')
      return
    }
    removeFromTeams(m.id)
    st.pendingEvo = st.pendingEvo.filter((x) => x !== m.id)
    st.mons = st.mons.filter((x) => x.id !== m.id)
    const bId = s.berry
    st.berries[bId]++
    addGold(RELEASE_GOLD)
    save()
    gotoBack('team', detailBackArg(arg))
    toast('Released ' + s.name + ' (+1 ' + BERRIES.find((b) => b.id === bId).name + ', +' + RELEASE_GOLD + ' gold)', GOLD)
  })
  mkTextS(30, 148, W - 60, 34, 28, WHITE, align.CENTER_H, s.name + '  Lv ' + m.lv)
  const fav = st.favKnown[m.sp] ? 'loves ' + BERRIES.find((b) => b.id === s.berry).name : 'favourite berry: ?'
  const name = elName(s)
  const info = name + '   ' + fav
  const w = (elementsOf(s).length > 1 ? 26 : 13) + info.length * 8
  const x = CX - w / 2
  drawElDots(x, 186, s, 10)
  mkText(x + (elementsOf(s).length > 1 ? 26 : 13), 180, w - (elementsOf(s).length > 1 ? 26 : 13), 24, 17, el.color, align.LEFT, info)
  const row = (y, label, frac, color, val) => {
    mkText(40, y - 5, 54, 20, 15, LILAC, align.LEFT, label)
    setBar(mkBar(96, y, 200, 10, color), frac, color)
    mkText(300, y - 5, 60, 20, 15, LILAC, align.LEFT, val)
  }
  row(212, 'HP', m.hp / st2.hp, hpColor(m.hp / st2.hp), hpShown(m.hp) + '/' + st2.hp)
  row(230, 'XP', m.lv >= MAX_LV ? 1 : m.xp / xpNext(m.lv), BLUE, m.lv >= MAX_LV ? 'MAX' : Math.floor((m.xp / xpNext(m.lv)) * 100) + '%')
  row(248, 'FOOD', m.full / 100, ORANGE, Math.round(m.full) + '')
  row(266, 'JOY', m.joy / 100, PINK, Math.round(m.joy) + '')
  mkText(24, s.evo ? 278 : 288, W - 48, 20, 16, WHITE, align.CENTER_H, 'ATK ' + st2.atk + '   DEF ' + st2.def + '   SPD ' + st2.spd)
  if (s.evo) mkText(24, 298, W - 48, 20, 15, LILAC, align.CENTER_H, 'evolves at Lv ' + s.evoLv + (s.evoPai ? ' + ' + s.evoPai + ' PAI' : '') + (s.evoSteps ? ' + ' + fmt(s.evoSteps) + ' steps' : ''))
  mkArtButton(26, 62, 'btn_moves', () => openMoveInfo(m))
  const slot = st.party.indexOf(m.id)
  mkArtButton(34, 322, slot === 0 ? 'btn_leader' : 'btn_lead', () => {
    if (slot === 0) return
    const ids = st.party.filter((x) => x !== m.id)
    ids.unshift(m.id)
    if (ids.length > PARTY_MAX) ids.pop()
    setActiveTeam(ids)
    save()
    goto('detail', arg, 1)
  })
  mkArtButton(143, 322, slot >= 0 ? 'btn_bench' : 'btn_join', () => {
    if (slot >= 0) {
      if (st.party.length <= 1) return toast('Keep at least one in the party', GOLD)
      setActiveTeam(st.party.filter((x) => x !== m.id))
    } else {
      if (st.party.length >= PARTY_MAX) return toast('Party is full (3). BENCH one first', GOLD)
      addToActiveTeam(m.id)
    }
    save()
    goto('detail', arg, 1)
  })
  mkArtButton(252, 322, 'btn_feed_s', () => goto('feed', { id: m.id, back: 'detail', from: arg.from, page: arg.page }, 1))
  mkArtButton(95, 376, 'btn_back', () => gotoBack('team', detailBackArg(arg)))
  // built last, so no button is drawn on top of the panel
  buildMoveInfoOverlay()
}

function tickDetail(t) {
  const u = screen.ui
  if (u.relUntil && t > u.relUntil) {
    u.relUntil = 0
    setArtButton(u.relBtn, true, 'btn_release')
  }
}

// ---------- feeding ----------
// One feeding rule shared by the FEED screen and the BAG tab. kind: 'berry' | 'treat'.
// Returns 'none' (out of stock), 'full' (too full to eat), 'fav' or 'ok'.
function feedMon(m, item, kind) {
  const s = SPECIES[m.sp]
  const mx = maxHp(m)
  const have = kind === 'berry' ? st.berries[item.id] || 0 : bagCount(item.id)
  if (have <= 0) return 'none'
  const heal = item.heal !== undefined ? item.heal : FEED_HEAL
  if (m.full >= 95 && m.hp >= mx && !item.xp) return 'full'
  if (kind === 'berry') st.berries[item.id]--
  else bagTake(item.id, 1)
  const fav = kind === 'berry' && s.berry === item.id
  m.full = clamp(m.full + (item.full || 0) + (fav ? FAV_FULL_BONUS : 0), 0, 100)
  m.joy = clamp(m.joy + (item.joy || 0) + (fav ? FAV_JOY_BONUS : 0), 0, 100)
  if (heal > 0) m.hp = Math.min(mx, m.hp + mx * heal)
  if (item.xp) gainXp(m, item.xp)
  if (fav) st.favKnown[m.sp] = true
  queueEvolution(m, null)
  return fav ? 'fav' : 'ok'
}

// the cell icon for a berry or a treat
function feedIcon(item, kind) {
  return kind === 'berry' ? 'item/berry_' + item.id + '.png' : 'item/it_' + item.id + '.png'
}

function buildFeed(arg) {
  const u = screen.ui
  const m = monById(arg.id)
  const fp = arg.fp ? 1 : 0
  const list = fp ? TREATS : BERRIES
  const kind = fp ? 'treat' : 'berry'
  u.m = m
  u.fp = fp
  u.item = list
  u.kind = kind
  mkArt(CX - 70, 4, 'plate140')
  u.img = mkImg(CX - 64, 8, 'mon/' + m.sp + '.png')
  mkTextS(30, 142, W - 60, 32, 25, WHITE, align.CENTER_H, SPECIES[m.sp].name)
  mkText(44, 174, 56, 20, 15, LILAC, align.LEFT, 'FOOD')
  u.food = mkBar(100, 178, 200, 12, ORANGE)
  mkText(44, 194, 56, 20, 15, LILAC, align.LEFT, 'JOY')
  u.joy = mkBar(100, 198, 200, 12, PINK)
  // BERRIES / TREATS page chips (swipe left or right too)
  const tabs = ['BERRIES', 'TREATS']
  tabs.forEach((label, i) => {
    mkRect(100 + i * 96, 218, 92, 24, i === fp ? 0x8a5ad8 : 0x2a2350, 12)
    mkTextS(100 + i * 96, 218, 92, 24, 13, i === fp ? WHITE : LILAC, align.CENTER_H, label)
    addTap(100 + i * 96, 216, 92, 28, () => { if (i !== fp) goto('feed', { id: m.id, back: arg.back, from: arg.from, page: arg.page, fp: i }) })
  })
  // one page at a time: only the active page's cells are built
  u.counts = list.map((it, i) => {
    const x = 33 + i * 82
    mkArt(x, 248, 'pnl_cell_feed')
    mkImg(x + 15, 256, feedIcon(it, kind))
    addTap(x, 248, 78, 92, () => feed(it))
    return mkTextS(x, 306, 78, 28, 20, WHITE, align.CENTER_H, '')
  })
  // once the favourite is known, highlight its cell so feeding it is one tap (berries only)
  if (kind === 'berry') {
    const favI = BERRIES.findIndex((b) => b.id === SPECIES[m.sp].berry)
    const favX = 33 + Math.max(0, favI) * 82
    u.favRing = mkRing(favX, 248, 78, 92, GOLD, 16, 3)
  } else u.favRing = null
  u.hint = mkTextS(24, 342, W - 48, 24, 16, LILAC, align.CENTER_H, kind === 'berry' ? 'Tap a berry to feed' : 'Tap a treat to feed')
  mkArtButton(95, 372, 'btn_back', () => {
    if (arg.back === 'detail') gotoBack('detail', { id: m.id, from: arg.from, page: arg.page })
    else home()
  })
  updateFeed()
}

function updateFeed() {
  const u = screen.ui
  setBar(u.food, u.m.full / 100)
  setBar(u.joy, u.m.joy / 100)
  const s = SPECIES[u.m.sp]
  const berryPage = u.kind === 'berry'
  const known = !!st.favKnown[u.m.sp]
  if (u.favRing) setVisible(u.favRing, berryPage && known)
  u.item.forEach((it, i) => {
    const n = berryPage ? st.berries[it.id] : bagCount(it.id)
    setText(u.counts[i], 'x' + n)
    const fav = berryPage && known && it.id === s.berry
    setTextColor(u.counts[i], n > 0 ? (fav ? GOLD : WHITE) : DIM)
  })
}

function feed(b) {
  const u = screen.ui
  const m = u.m
  const s = SPECIES[m.sp]
  const berryPage = u.kind === 'berry'
  const res = feedMon(m, b, u.kind)
  if (res === 'none') return toast('No ' + b.name + (berryPage ? 's' : '') + (berryPage ? ': walk to find more' : ': buy more in the SHOP'), GOLD)
  if (res === 'full') return toast(s.name + ' is full!', ORANGE)
  if (res === 'fav') {
    setText(u.hint, 'Its FAVOURITE! Lots of JOY!')
    setTextColor(u.hint, PINK)
    buzz('strong', 'other')
  } else {
    if (b.heal) setText(u.hint, 'Hearty! HP restored!')
    else if (b.xp) setText(u.hint, 'Yum! +' + b.xp + ' XP!')
    else if (u.fp) setText(u.hint, 'So sweet!')
    else setText(u.hint, pick(['Yum!', 'Munch munch...', 'Tasty!', 'Thanks!']))
    setTextColor(u.hint, WHITE)
    buzz('light', 'other')
  }
  if (st.pendingEvo.indexOf(m.id) >= 0) toast(s.name + ' is ready to evolve!', GOLD)
  updateFeed()
  save()
}

// ---------- book ----------
// The grid shows "???" until you have met a creature, then its name. The sprite is
// a silhouette until you catch it. Tapping a creature opens its page with a full
// "where to find it" explanation, built from the same settings the game uses.

// how a real-life condition works, in full
function condText(c) {
  if (c === 'rain') return 'Only on rainy or stormy days (watch forecast).'
  if (c === 'sun') return 'Only on sunny days, in daylight (06:00 - 20:00).'
  if (c === 'kcal') return 'Only after you burn ' + fmt(KCAL_SPAWN) + ' kcal in a day.'
  if (c === 'weekend') return 'Only on Saturday and Sunday, 12:00 - 18:00.'
  if (c === 'mist') return 'On foggy or hazy days, or at night after ' + fmt(MIST_NIGHT_STEPS) + ' steps that day.'
  if (c === 'north') return 'Point the top of your watch NORTH when you tap EXPLORE. The den shows which way you face.'
  if (c === 'dawn') return 'Point the top of your watch EAST when you explore, between 05:00 and 09:00.'
  if (c === 'compass') return 'Anywhere, if your watch has a calibrated compass. In battle it points somewhere: face that way or it may get away.'
  if (c === 'dusk') return 'Point the top of your watch WEST when you explore, between ' + DUSK_HOURS[0] + ':00 and ' + DUSK_HOURS[1] + ':00.'
  if (c === 'south') return 'Point the top of your watch SOUTH when you explore, between ' + NOON_HOURS[0] + ':00 and ' + NOON_HOURS[1] + ':00.'
  if (c === 'spin') return 'With the den open, turn around in a full circle, then tap EXPLORE within ' + SPIN_WINDOW_MS / 1000 + ' seconds. The den says "spun!".'
  if (c === 'steady') return 'With the den open, keep the watch pointing the same way for ' + STEADY_MS / 1000 + ' seconds, then tap EXPLORE. The den says "steady".'
  if (c === 'battery') return 'Only when your watch battery is under ' + LOW_BATTERY + '%.'
  if (c === 'halloween') return 'Only from ' + HALLOWEEN[0][1] + ' ' + MONTHS[HALLOWEEN[0][0] - 1] + ' to ' + HALLOWEEN[1][1] + ' ' + MONTHS[HALLOWEEN[1][0] - 1] + '.'
  if (c === 'december') return 'Only in December.'
  if (c === 'easter') return 'Only in Easter week: from Palm Sunday to Easter Monday (Western or Orthodox Easter).'
  if (c === 'newyear') return 'Only around New Year: ' + dateRange(NEWYEAR) + '.'
  if (c === 'valentine') return 'Only around Valentine\'s Day: ' + dateRange(VALENTINE) + '.'
  if (c === 'midsummer') return 'Only on midsummer nights: ' + dateRange(MIDSUMMER) + '.'
  if (c === 'friday13') return 'Only on a Friday the 13th.'
  return ''
}

// the full "where to find it" text for one creature
// worst: pretend you have met nobody (the longest version, used to pick the text size)
function findText(id, worst) {
  const s = SPECIES[id]
  const parts = []
  if (PRE[id]) {
    const p = SPECIES[PRE[id]]
    // name the earlier form only once you have met it yourself (no spoilers)
    const metPre = !worst && (st.seen[PRE[id]] || st.caught[PRE[id]])
    parts.push('Evolves from ' + (metPre ? p.name : "one you haven't met yet") + ' at Lv ' + p.evoLv + (p.evoPai ? ' with ' + p.evoPai + '+ weekly PAI' : '') + (p.evoSteps ? ' after walking ' + fmt(p.evoSteps) + ' steps as your lead' : '') + '. Also wild once your lead is Lv ' + (PRE[PRE[id]] ? WILD_FINAL_LV : WILD_EVOLVED_LV) + '+.')
  }
  if (s.dream) parts.push('Rare. After a night of ' + (DREAM_SLEEP_MIN / 60) + 'h+ sleep it may wait as a DREAM VISITOR in the morning.')
  else if (s.legend === 'steps') parts.push('LEGEND, only one. Appears once the game has counted ' + fmt(LEGEND_STEPS) + ' of your steps (' + (worst ? fmt(LEGEND_STEPS) : fmt(st.life.steps)) + ' so far), in ' + pct(LEGEND_CHANCE) + ' of explores.')
  else if (s.legend === 'streak') parts.push('LEGEND, only one. Appears after a ' + STREAK_DAYS + '-day streak of ' + fmt(STREAK_STEPS) + '+ steps a day (now ' + (worst ? STREAK_DAYS : streakNow()) + '), in ' + pct(LEGEND_CHANCE) + ' of explores. If it faints it is back tomorrow.')
  else if (RARES.some((r) => r.id === id)) {
    const r = RARES.find((x) => x.id === id)
    parts.push('Rare. ' + r.text + ', in ' + pct(r.chance) + ' of explores.')
  }
  if (s.cond) parts.push(condText(s.cond) + ((s.condWeight || COND_WEIGHT) > 1 ? ' Easier to meet while that lasts.' : ''))
  if (s.time === 'night') parts.push('Only at night (20:00 - 06:00).' + (s.el === 'shadow' ? ' Shadow ones are 3x as likely then.' : ''))
  if (STARTERS.indexOf(id) >= 0) parts.push('One of the three starters.')
  if (!parts.length || (STARTERS.indexOf(id) >= 0 && !s.cond && !s.time)) parts.push('Anywhere, any time: spend a TRACK on EXPLORE.')
  return parts.join(' ')
}

// ---------- book filters & stats ----------
// session-only filter state, kept while browsing in and out of creature pages
const BOOK_FILTER = { el: null, rarity: null, caught: null }
const BOOK_RARITY = {
  common: { name: 'COMMON', color: LILAC },
  uncommon: { name: 'UNCOMMON', color: BLUE },
  event: { name: 'EVENT', color: PINK },
  rare: { name: 'RARE', color: GOLD },
  legend: { name: 'LEGEND', color: PURPLE }
}
const BOOK_RARITY_KEYS = ['common', 'uncommon', 'event', 'rare', 'legend']
// calendar-limited creatures get EVENT; night, weather and compass-gated ones
// stay UNCOMMON. Every evolved form inherits its first form's tier, and the
// everyday activity/time conditions count as COMMON. Battle rarity is separate
// (rarityOf above), so catch rates and ring speed do not change.
const BOOK_EVENT_CONDS = ['halloween', 'december', 'easter', 'newyear', 'valentine', 'midsummer', 'friday13']
const BOOK_UNCOMMON_CONDS = ['rain', 'sun', 'mist', 'north', 'south', 'compass']
const BOOK_CAUGHT = [
  { key: null, name: 'ALL' },
  { key: 'caught', name: 'CAUGHT' },
  { key: 'missing', name: 'MISSING' }
]

// legends get their own tier here; battle rarity still counts them as rare
function bookRarity(id) {
  let root = id
  while (PRE[root]) root = PRE[root]
  const s = SPECIES[root]
  if (s.legend) return 'legend'
  if (s.rare) return 'rare'
  if (BOOK_EVENT_CONDS.indexOf(s.cond) >= 0) return 'event'
  if (s.time === 'night' || BOOK_UNCOMMON_CONDS.indexOf(s.cond) >= 0) return 'uncommon'
  return 'common'
}
function bookList() {
  return BOOK.filter((id) => {
    const s = SPECIES[id]
    if (BOOK_FILTER.el && elementsOf(s).indexOf(BOOK_FILTER.el) < 0) return false
    if (BOOK_FILTER.rarity && bookRarity(id) !== BOOK_FILTER.rarity) return false
    if (BOOK_FILTER.caught === 'caught' && !st.caught[id]) return false
    if (BOOK_FILTER.caught === 'missing' && st.caught[id]) return false
    return true
  })
}
function bookStats(ids) {
  let caught = 0
  let seen = 0
  for (const id of ids) {
    if (st.caught[id]) caught++
    if (st.caught[id] || st.seen[id]) seen++
  }
  return { caught, seen, total: ids.length }
}
function bookPct(n, total) {
  return total > 0 ? Math.round((n / total) * 100) + '%' : '0%'
}
function bookFilterSummary() {
  const parts = []
  if (BOOK_FILTER.el) parts.push(SHORT[BOOK_FILTER.el] || ELEMENTS[BOOK_FILTER.el].name)
  if (BOOK_FILTER.rarity) parts.push(BOOK_RARITY[BOOK_FILTER.rarity].name)
  if (BOOK_FILTER.caught === 'caught') parts.push('CAUGHT')
  if (BOOK_FILTER.caught === 'missing') parts.push('MISSING')
  return parts.length ? parts.join(', ') + ' >' : 'FILTER >'
}

// when the Book is open as the TEAM picker, `pick` is the slot being filled
function bookArgFor(pick, page) {
  return pick === null || pick === undefined ? page : { pick, page }
}

function buildBook(arg) {
  const per = 12
  const view = bookList()
  const gridPages = Math.max(1, Math.ceil(view.length / per))
  const pages = gridPages + 1 // the last page: badges and rewards
  const pick = arg && typeof arg === 'object' && arg.pick !== undefined ? arg.pick : null
  let page = arg && typeof arg === 'object' ? arg.page : arg
  page = clamp(page || 0, 0, pages - 1)
  screen.page = page
  screen.pages = pages
  screen.bookPick = pick
  const all = bookStats(BOOK)
  const match = bookStats(view)
  const filtered = !!(BOOK_FILTER.el || BOOK_FILTER.rarity || BOOK_FILTER.caught)
  mkArtC(2, 't_book')
  // header line: completion (or the filtered match) on the left, filter button on the right
  if (pick !== null) {
    const left = 'PICK FOR PARTY ' + (st.teamIdx + 1)
    mkText(20, 42, 154, 24, 13, GOLD, align.LEFT, left)
    const summary = bookFilterSummary()
    mkTextS(174, 42, 198, 24, fitSize(summary, 196, 24, 12, 9), LILAC, align.RIGHT, summary)
  } else if (filtered) {
    const left = 'MATCH ' + match.caught + '/' + match.total + ' - ' + bookPct(match.caught, match.total)
    mkText(20, 42, 152, 24, fitSize(left, 150, 24, 13, 10), LILAC, align.LEFT, left)
    const summary = bookFilterSummary()
    mkTextS(174, 42, 198, 24, fitSize(summary, 196, 24, 12, 9), GOLD, align.RIGHT, summary)
  } else {
    const left = 'CAUGHT ' + all.caught + '/' + all.total + ' - ' + bookPct(all.caught, all.total) + '  SEEN ' + all.seen + '/' + all.total
    mkText(20, 42, 252, 24, fitSize(left, 250, 24, 13, 10), LILAC, align.LEFT, left)
    mkTextS(278, 42, 94, 24, 13, GOLD, align.RIGHT, 'FILTER >')
  }
  addTap(0, 38, W, 30, openBookFilter)
  if (page === pages - 1) buildRewards()
  else if (!view.length) {
    mkTextS(40, 140, W - 80, 80, 18, LILAC, align.CENTER_H, 'No Wristlings match these filters.\nTap FILTER to change them.')
  } else view.slice(page * per, page * per + per).forEach((id, i) => {
    const x = 37 + (i % 4) * 80
    const y = 68 + Math.floor(i / 4) * 82
    mkArt(x, y, 'pnl_cell')
    const caught = st.caught[id]
    const seen = caught || st.seen[id]
    mkImg(x + 6, y + 2, 'mon/' + id + (caught ? '_s' : '_x') + '.png')
    mkText(x, y + 60, 76, 20, 13, caught ? WHITE : seen ? LILAC : DIM, align.CENTER_H, seen ? SPECIES[id].name : '???')
    addTap(x, y, 76, 80, () => {
      if (pick !== null) pickTeamSpecies(id, pick)
      else openBookInfo(id, page)
    })
  })
  mkArtButton(50, 316, 'btn_prev', () => goto('book', bookArgFor(pick, (page + pages - 1) % pages), -1))
  mkTextS(130, 316, 130, 50, 20, LILAC, align.CENTER_H, page + 1 + ' / ' + pages)
  mkArtButton(260, 316, 'btn_next', () => goto('book', bookArgFor(pick, (page + 1) % pages), 1))
  mkArtButton(95, 372, 'btn_back', () => {
    if (pick !== null) leaveTeamPicker()
    else home()
  })
}

// the filter / completion overlay. Taps are routed here by fireTap while it is open.
function buildBookFilterOverlay() {
  const ui = screen.ui
  const o = (ui.filterMenu = { ws: [], open: false, dirty: false, elRows: [], rarRows: [] })
  const add = (w) => {
    o.ws.push(w)
    return w
  }
  add(mkRect(0, 0, W, H, INK, 0))
  add(mkArt(20, 20, 'pnl_big'))
  add(mkTextS(30, 28, W - 60, 30, 24, GOLD, align.CENTER_H, 'BOOK FILTER'))
  o.stats = add(mkText(24, 58, W - 48, 20, 13, LILAC, align.CENTER_H, ''))

  const addSection = (label, y) => {
    add(mkText(38, y, 200, 16, 12, LILAC, align.LEFT, label))
  }
  const addRow = (rows, key, col, y, dotColor, w, h) => {
    const x = col === 0 ? 38 : 198
    const bg = add(mkRect(x - 3, y, w + 6, h, 0x342b66, 8))
    setVisible(bg, false)
    const dot = add(mkRect(x + 5, y + (h - 10) / 2, 10, 10, dotColor, 5))
    const text = add(mkTextS(x + 21, y, w - 24, h, 13, WHITE, align.LEFT, ''))
    const row = { key, x: x - 3, y: y - 1, w: w + 6, h: h + 2, bg, dot, text }
    rows.push(row)
    return row
  }

  addSection('ELEMENT', 78)
  const elKeys = [null].concat(Object.keys(ELEMENTS))
  elKeys.forEach((key, i) => {
    const col = i % 2
    const y = 94 + Math.floor(i / 2) * 26
    addRow(o.elRows, key, col, y, key ? ELEMENTS[key].color : GOLD, 152, 24)
  })
  addSection('RARITY', 228)
  const rarKeys = [null].concat(BOOK_RARITY_KEYS)
  rarKeys.forEach((key, i) => {
    const col = i % 2
    const y = 244 + Math.floor(i / 2) * 26
    addRow(o.rarRows, key, col, y, key ? BOOK_RARITY[key].color : GOLD, 152, 24)
  })

  // caught / missing filter row: three little pills (ALL, CAUGHT, MISSING)
  const cy = 324
  add(mkTextS(43, cy, 62, 26, 12, LILAC, align.LEFT, 'SHOW'))
  o.caughtBtns = BOOK_CAUGHT.map((m, i) => {
    const x = 106 + i * 82
    const bg = add(mkRect(x, cy + 3, 78, 20, 0x4a4466, 10))
    const txt = add(mkTextS(x, cy + 3, 78, 20, 12, WHITE, align.CENTER_H, m.name))
    return { key: m.key, x, y: cy, w: 78, h: 26, bg, txt }
  })

  add(mkArt(38, 354, 'btn_filter_clear'))
  add(mkArt(212, 354, 'btn_filter_done'))
  add(mkText(30, 394, W - 60, 18, 13, DIM, align.CENTER_H, 'tap outside to close'))
  o.ws.forEach((w) => setVisible(w, false))
}

function updateBookFilterPanel() {
  const o = screen.ui.filterMenu
  if (!o) return
  const all = bookStats(BOOK)
  setText(o.stats, 'Caught ' + all.caught + '/' + all.total + ' - ' + bookPct(all.caught, all.total) + '   Seen ' + all.seen + '/' + all.total)
  o.elRows.forEach((row) => {
    const ids = row.key ? BOOK.filter((id) => elementsOf(SPECIES[id]).indexOf(row.key) >= 0) : BOOK
    const c = bookStats(ids).caught
    setText(row.text, (row.key ? ELEMENTS[row.key].name : 'ALL') + '  ' + c + '/' + ids.length)
    const sel = BOOK_FILTER.el === row.key
    setVisible(row.bg, sel)
    setTextColor(row.text, sel ? GOLD : WHITE)
  })
  const elBase = BOOK_FILTER.el
    ? BOOK.filter((id) => elementsOf(SPECIES[id]).indexOf(BOOK_FILTER.el) >= 0)
    : BOOK
  o.rarRows.forEach((row) => {
    const ids = row.key ? elBase.filter((id) => bookRarity(id) === row.key) : elBase
    const c = bookStats(ids).caught
    setText(row.text, (row.key ? BOOK_RARITY[row.key].name : 'ALL') + '  ' + c + '/' + ids.length)
    const sel = BOOK_FILTER.rarity === row.key
    setVisible(row.bg, sel)
    setTextColor(row.text, sel ? GOLD : WHITE)
  })
  o.caughtBtns.forEach((btn) => {
    const sel = BOOK_FILTER.caught === btn.key
    setRect(btn.bg, { color: sel ? GREEN : 0x4a4466 })
    setTextColor(btn.txt, sel ? WHITE : LILAC)
  })
}

function openBookFilter() {
  if (!screen.ui.filterMenu) {
    buildBookFilterOverlay()
    raiseTouchLayer()
  }
  const o = screen.ui.filterMenu
  if (!o || o.open) return
  o.ws.forEach((w) => setVisible(w, true))
  o.open = true
  o.dirty = false
  updateBookFilterPanel()
}
function closeBookFilter() {
  const o = screen.ui.filterMenu
  if (!o || !o.open) return
  o.ws.forEach((w) => setVisible(w, false))
  o.open = false
  if (o.dirty) goto('book', bookArgFor(screen.bookPick, 0))
}
function bookFilterTap(x, y) {
  const o = screen.ui.filterMenu
  if (!o) return
  const hit = (r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h
  for (const row of o.elRows) {
    if (!hit(row)) continue
    const next = row.key !== null && BOOK_FILTER.el === row.key ? null : row.key
    if (next !== BOOK_FILTER.el) {
      BOOK_FILTER.el = next
      o.dirty = true
    }
    updateBookFilterPanel()
    return
  }
  for (const row of o.rarRows) {
    if (!hit(row)) continue
    const next = row.key !== null && BOOK_FILTER.rarity === row.key ? null : row.key
    if (next !== BOOK_FILTER.rarity) {
      BOOK_FILTER.rarity = next
      o.dirty = true
    }
    updateBookFilterPanel()
    return
  }
  for (const btn of o.caughtBtns) {
    if (x >= btn.x && x < btn.x + btn.w && y >= btn.y && y < btn.y + btn.h) {
      if (BOOK_FILTER.caught !== btn.key) {
        BOOK_FILTER.caught = btn.key
        o.dirty = true
      }
      updateBookFilterPanel()
      return
    }
  }
  if (x >= 38 && x < 178 && y >= 354 && y < 390) {
    if (BOOK_FILTER.el || BOOK_FILTER.rarity || BOOK_FILTER.caught) o.dirty = true
    BOOK_FILTER.el = null
    BOOK_FILTER.rarity = null
    BOOK_FILTER.caught = null
    updateBookFilterPanel()
    return
  }
  if (x >= 212 && x < 352 && y >= 354 && y < 390) {
    closeBookFilter()
    return
  }
  if (x < 20 || x >= W - 20 || y < 20 || y >= H - 20) closeBookFilter()
}

// the book's last page: a badge per category, and the next reward
function buildRewards() {
  const size = pageTextSize()
  BADGES.forEach((b, i) => {
    const [got, all] = badgeCount(b)
    const done = !!st.badges[b.id]
    const y = 70 + i * 26
    mkText(44, y, 220, 24, size, done ? GOLD : LILAC, align.LEFT, (done ? 'BADGE  ' : '') + b.name)
    mkText(250, y, 96, 24, size, done ? GOLD : WHITE, align.RIGHT, got + ' / ' + all)
  })
  const nx = nextMilestone()
  mkTextS(24, 274, W - 48, 42, size, GREEN, align.CENTER_H, nx ? 'At ' + nx[0] + ' caught: ' + rewardText(nx[1], nx[2], nx[3]) : 'Every book reward collected!')
}

// ---------- goals (purple star on the den) ----------
// The three tabs share one screen. Goal cards and the badge rows are built once
// (badge rows lazily) and then updated in place, so taps and page swipes never
// delete and recreate dozens of widgets.
function buildGoals(arg) {
  const u = screen.ui
  const pages = 3
  const page = clamp(arg || 0, 0, pages - 1)
  screen.page = page
  screen.pages = pages
  mkArtC(2, 't_goals')
  const tabs = ['DAILY', 'WEEKLY', 'BADGES']
  u.goalTabs = tabs.map((label, i) => tabChip(55 + i * 99, 44, 82, 32, label, i === page, () => {
    if (i !== screen.page) showGoalsPage(i)
  }))
  u.goalCards = null
  u.badgeRows = null
  if (page === 2) buildBadgePage()
  else buildGoalCards()
  mkArtButton(120, 384, 'btn_back_s', () => gotoBack('den'))
}

function showGoalsPage(page) {
  const u = screen.ui
  page = clamp(page, 0, 2)
  screen.page = page
  u.goalTabs.forEach((chip, i) => setTabChip(chip, i === page))
  let built = false
  if (page === 2) {
    if (!u.badgeRows) {
      buildBadgePage()
      built = true
    }
    setGroupVisible(u.goalWs, false)
    setGroupVisible(u.badgeWs, true)
    updateBadgePage()
  } else {
    if (!u.goalCards) {
      buildGoalCards()
      built = true
    }
    setGroupVisible(u.badgeWs, false)
    setGroupVisible(u.goalWs, true)
    updateGoalCards(syncGoals(), page === 1)
  }
  if (built && screen.touch) raiseTouchLayer()
}
function setGroupVisible(ws, on) {
  if (!ws) return
  for (const o of ws) setVisible(o, on)
}

function buildGoalCards() {
  const u = screen.ui
  const g = syncGoals()
  const p0 = screen.poss.length
  u.goalCards = goalList(false).map((goal, i) => {
    const y = 84 + i * 86
    const bg = mkArt(28, y, 'pnl_goal')
    const title = mkTextS(42, y + 8, 208, 24, 18, WHITE, align.LEFT, '')
    const status = mkTextS(250, y + 8, 98, 24, 14, GOLD, align.RIGHT, '')
    const bar = mkBar(42, y + 40, 190, 12, goal.color)
    const prog = mkTextS(238, y + 34, 110, 22, 13, WHITE, align.RIGHT, '')
    const reward = mkText(42, y + 55, 306, 18, 12, GOLD, align.LEFT, '')
    addTap(28, y, 334, 80, () => {
      if (screen.page > 1) return
      const weekly = screen.page === 1
      claimGoal(weekly, goalList(weekly)[i])
    })
    return { bg, title, status, bar, prog, reward }
  })
  u.goalFoot = mkText(30, 346, W - 60, 20, 13, DIM, align.CENTER_H, '')
  u.goalWs = screen.poss.slice(p0)
  updateGoalCards(g, screen.page === 1)
}

function updateGoalCards(g, weekly) {
  const u = screen.ui
  if (!u.goalCards || !g) return
  goalList(weekly).forEach((goal, i) => {
    const c = u.goalCards[i]
    const prog = goalProgress(g, weekly, goal)
    const done = prog >= goal.target
    const claimed = goalClaimed(g, weekly, goal)
    const ready = done && !claimed
    setSrc(c.bg, artSrc(ready ? 'pnl_goal_hot' : 'pnl_goal'))
    setText(c.title, goal.text)
    setTextColor(c.title, claimed ? LILAC : WHITE)
    const status = ready ? 'CLAIM!' : claimed ? 'DONE' : ''
    setVisible(c.status, !!status)
    if (status) {
      setText(c.status, status)
      setTextColor(c.status, ready ? GOLD : GREEN)
    }
    setBar(c.bar, prog / goal.target, claimed ? GREEN : ready ? GOLD : goal.color)
    setText(c.prog, fmt(prog) + '/' + fmt(goal.target))
    setTextColor(c.prog, claimed ? GREEN : WHITE)
    setText(c.reward, 'Reward: ' + goalRewardText(goal.reward))
    setTextColor(c.reward, claimed ? DIM : GOLD)
  })
  setText(u.goalFoot, weekly ? 'New weekly goals on Monday' : 'New daily goals at midnight')
}

function buildBadgePage() {
  const u = screen.ui
  const pages = Math.max(1, Math.ceil(BADGE_TRACKS.length / BADGES_PER_PAGE))
  badgePage = clamp(badgePage, 0, pages - 1)
  const p0 = screen.poss.length
  // header: how many badges are unlocked and which page (swipe left/right to turn the pages)
  u.badgeHead = mkTextS(20, 80, W - 40, 18, 13, GOLD, align.CENTER_H, '')
  u.badgeRows = []
  for (let i = 0; i < BADGES_PER_PAGE; i++) {
    const x = 28
    const y = 98 + i * 57
    const bg = mkArt(x, y, 'pnl_row_s')
    const star = mkArt(x + 8, y + 15, 'ico_star_off')
    const name = mkText(x + 40, y + 5, 170, 20, 14, WHITE, align.LEFT, '')
    const val = mkText(x + 216, y + 5, 102, 20, 14, WHITE, align.RIGHT, '')
    const tiers = []
    for (let k = 0; k < BADGE_MAX_TIERS; k++) tiers.push(mkText(x + 40, y + 28, 52, 20, 12, DIM, align.CENTER_H, ''))
    u.badgeRows.push({ bg, star, name, val, tiers })
  }
  u.badgeWs = screen.poss.slice(p0)
  updateBadgePage()
}

function updateBadgePage() {
  const u = screen.ui
  if (!u.badgeRows) return
  const { done, total } = badgeTotals()
  const pages = Math.max(1, Math.ceil(BADGE_TRACKS.length / BADGES_PER_PAGE))
  badgePage = clamp(badgePage, 0, pages - 1)
  setText(u.badgeHead, 'BADGES ' + done + '/' + total + '   PAGE ' + (badgePage + 1) + '/' + pages)
  const start = badgePage * BADGES_PER_PAGE
  for (let i = 0; i < u.badgeRows.length; i++) {
    const row = u.badgeRows[i]
    const t = BADGE_TRACKS[start + i]
    const show = !!t
    setVisible(row.bg, show)
    setVisible(row.star, show)
    setVisible(row.name, show)
    setVisible(row.val, show)
    if (!show) {
      for (const o of row.tiers) setVisible(o, false)
      continue
    }
    const val = badgeTrackValue(t)
    const unlocked = badgeTrackUnlocked(t, val)
    const n = t.tiers.length
    setSrc(row.star, artSrc(unlocked ? 'ico_star' : 'ico_star_off'))
    setText(row.name, t.name)
    setTextColor(row.name, unlocked ? WHITE : LILAC)
    setText(row.val, fmt(val))
    setTextColor(row.val, unlocked ? GOLD : WHITE)
    // tier thresholds: gold = reached, white = next tier, dim = still to go
    const slotW = Math.min(52, Math.floor(272 / n))
    for (let k = 0; k < row.tiers.length; k++) {
      const o = row.tiers[k]
      const on = k < n
      setVisible(o, on)
      if (!on) continue
      const tx = 68 + k * slotW
      setTextStyle(o, { x: tx, w: slotW })
      if (o.sh) setTextStyle(o.sh, { x: tx + 1, w: slotW })
      setText(o, badgeTierLabel(t, t.tiers[k]))
      setTextColor(o, k < unlocked ? GOLD : k === unlocked ? WHITE : DIM)
    }
  }
}

// one creature's page, on top of the grid (a tap anywhere closes it)
// ---------- one text size for the guide and the book ----------
// The biggest size at which EVERY guide page and every book page fits, so all of
// them look the same. Worked out once (the texts only change with the game data).
const GUIDE_BOX = { x: 28, y: 66, w: 334, h: 296 }
const BOOK_BOX = { x: 28, y: 232, w: 334, h: 154 }
let pageSize = 0
function pageTextSize() {
  if (pageSize) return pageSize
  let size = 18
  for (const p of guidePages()) if (p.text) size = Math.min(size, fitSize(p.text, GUIDE_BOX.w, GUIDE_BOX.h, 18, 12))
  for (const id of BOOK) size = Math.min(size, fitSize(findText(id, true), BOOK_BOX.w, BOOK_BOX.h, 18, 12))
  pageSize = size
  return size
}

function buildBookPage(id, page) {
  const s = SPECIES[id]
  const caught = st.caught[id]
  const seen = caught || st.seen[id]
  mkRect(0, 0, W, H, INK, 0)
  mkArt(20, 20, 'pnl_big')
  mkArt(CX - 70, 24, 'plate140')
  if (caught) mkImg(CX - 64, 28, 'mon/' + id + '.png')
  else mkImg(CX - 32, 58, 'mon/' + id + '_x.png')
  mkTextS(30, 162, W - 60, 30, 26, caught ? WHITE : seen ? LILAC : DIM, align.CENTER_H, seen ? s.name : '???')
  const status = caught ? 'CAUGHT' : seen ? 'MET, NOT CAUGHT YET' : 'NOT MET YET'
  if (seen) {
    const name = elName(s)
    const tail = '  ·  ' + BOOK_RARITY[bookRarity(id)].name
    const line = name + tail
    const dotsW = s.el2 ? 23 : 10 // one dot, or two with a 3 px gap
    const lineW = Math.ceil(textW(line, 15))
    const x = CX - (dotsW + 8 + lineW) / 2
    drawElDots(x, 195, s, 10)
    // a roomy box (never wraps, so the rarity can't be clipped); the text starts at x
    mkText(x + dotsW + 8, 190, Math.min(W - 40, lineW + 60), 20, 15, caught ? GREEN : seen ? GOLD : DIM, align.LEFT, line)
  } else {
    mkText(30, 190, W - 60, 20, 15, DIM, align.CENTER_H, status)
  }
  mkText(30, 210, W - 60, 22, 15, GOLD, align.CENTER_H, 'WHERE TO FIND IT')
  mkText(BOOK_BOX.x, BOOK_BOX.y, BOOK_BOX.w, BOOK_BOX.h, pageTextSize(), WHITE, align.CENTER_H, findText(id))
  mkText(30, 390, W - 60, 22, 14, DIM, align.CENTER_H, 'tap anywhere to close')
  addTap(0, 0, W, H, closeBookInfo)
}
// the creature page sits on top of the grid (the grid stays as it was, nothing rebuilt)
function openBookInfo(id, page) {
  if (screen.name !== 'book' || screen.infoLayer) return
  const layer = { w0: screen.ws.length - 1, p0: screen.poss.length, t0: screen.taps.length }
  screen.infoLayer = layer
  buildBookPage(id, page)
  raiseTouchLayer()
}
function closeBookInfo() {
  const layer = screen.infoLayer
  if (!layer) return
  screen.infoLayer = null
  const gone = screen.ws.splice(layer.w0, screen.ws.length - layer.w0 - 1)
  clearWidgets(gone)
  screen.poss.length = layer.p0
  screen.taps.length = layer.t0
}

// ---------- shop: the SHOP / BAG screen (gold coin on the den = SHOP, swipe left = BAG) ----------
// One screen, two tabs; 4 rows per page on pnl_row; only the active tab and page are
// built. The confirm panel and the Wristling picker are lazy overlays built once.
const SHOP_ROW_Y = 88
const SHOP_ROW_H = 76
const SHOP_ROWS_PER_PAGE = 3

function bagOwned() {
  return SHOP_ITEMS.filter((it) => {
    if (it.kind === 'berry') return (st.berries[it.id] || 0) > 0
    if (it.kind === 'charm') return st.charms > 0
    return bagCount(it.id) > 0
  })
}
function bagCountOf(it) {
  if (it.kind === 'berry') return st.berries[it.id] || 0
  if (it.kind === 'charm') return st.charms
  return bagCount(it.id)
}
// icon widget source for a shop item (existing item art for berries and charm, ui art for the rest)
function itemSrc(it) {
  return it.icon
}
function itemArtKey(it) {
  return it.icon.indexOf('ui/') === 0 ? it.icon.slice(3) : null
}
function drawItemIcon(it, x, y) {
  const key = itemArtKey(it)
  if (key) return mkArt(x, y, key.replace('.png', ''))
  return mkImg(x, y, it.icon)
}

function buildShop(arg) {
  const u = screen.ui
  const tab = arg && arg.tab === 'bag' ? 'bag' : 'shop'
  const shop = syncShop()
  shop.seenDay = dayKey(now()) // the den's shop badge goes quiet once the shop has been opened
  const list = tab === 'shop' ? dailyStock().map(shopItem) : bagOwned()
  const pages = Math.max(1, Math.ceil(list.length / SHOP_ROWS_PER_PAGE))
  const page = clamp((arg && arg.page) || 0, 0, pages - 1)
  screen.page = page
  screen.pages = pages
  screen.tab = tab
  u.tab = tab
  u.qty = {} // x1 / x5 choice per berry row
  u.rows = []
  mkArtC(2, 't_shop')
  // header below the title: SHOP / GOLD / BAG, centered as a group. SHOP and BAG use the
  // smaller chip so the rounded screen corners never clip them; GOLD sits in the middle.
  const tabs = [['shop', 'SHOP', 55, 82], ['bag', 'BAG', 253, 82]]
  tabs.forEach(([t, label, x, w]) => {
    tabChip(x, 44, w, 32, label, t === tab, () => { if (t !== tab) goto('shop', { tab: t, page: 0 }, t === 'bag' ? 1 : -1) })
  })
  mkArt(143, 44, 'pnl_chip_s')
  mkTextS(143, 44, 104, 32, 15, GOLD, align.CENTER_H, 'GOLD ' + fmt(st.gold || 0))
  // pager line and BACK share the same place on every page
  if (pages > 1) mkText(30, 334, W - 60, 18, 12, DIM, align.CENTER_H, 'swipe for more  ·  ' + (page + 1) + ' / ' + pages)
  mkArtButton(120, 380, 'btn_back_s', () => gotoBack('den'))

  if (!list.length) {
    mkTextS(34, 160, W - 68, 60, 17, LILAC, align.CENTER_H, tab === 'bag' ? 'Your BAG is empty.\nBuy items in the SHOP.' : 'Sold out today!')
    return
  }
  const slice = list.slice(page * SHOP_ROWS_PER_PAGE, page * SHOP_ROWS_PER_PAGE + SHOP_ROWS_PER_PAGE)
  slice.forEach((it, i) => {
    const y = SHOP_ROW_Y + i * SHOP_ROW_H
    mkArt(28, y, 'pnl_row')
    drawItemIcon(it, 38, y + 12)
    mkTextS(92, y + 4, 140, 26, 18, WHITE, align.LEFT, it.name)
    mkText(92, y + 29, 150, 18, 12, LILAC, align.LEFT, it.sub)
    if (tab === 'shop') buildShopRow(u, it, y)
    else buildBagRow(u, it, y)
  })
}

function buildShopRow(u, it, y) {
  const left = shopLeft(it)
  const qty = it.kind === 'berry' ? (u.qty[it.id] || 1) : 1
  const price = mkTextS(218, y + 3, 128, 24, 17, left > 0 ? GOLD : DIM, align.RIGHT, left > 0 ? String(it.price * qty) + ' G' : 'SOLD OUT')
  mkText(218, y + 25, 128, 16, 11, left > 0 ? LILAC : DIM, align.RIGHT, left > 0 ? left + ' left today' : 'back tomorrow')
  const row = { it, price }
  if (it.kind === 'berry' && left > 0) {
    const c1 = mkRect(250, y + 44, 40, 22, qty === 1 ? GOLD : 0x4a4466, 11)
    const t1 = mkText(250, y + 44, 40, 22, 12, qty === 1 ? INK : WHITE, align.CENTER_H, 'x1')
    const c5 = mkRect(296, y + 44, 40, 22, qty === 5 ? GOLD : 0x4a4466, 11)
    const t5 = mkText(296, y + 44, 40, 22, 12, qty === 5 ? INK : WHITE, align.CENTER_H, 'x5')
    row.c1 = c1
    row.t1 = t1
    row.c5 = c5
    row.t5 = t5
    const setQty = (q) => {
      u.qty[it.id] = q
      const on = q === 1
      setRect(c1, { color: on ? GOLD : 0x4a4466 })
      setTextColor(t1, on ? INK : WHITE)
      setRect(c5, { color: on ? 0x4a4466 : GOLD })
      setTextColor(t5, on ? WHITE : INK)
      setText(price, shopLeft(it) > 0 ? String(it.price * q) + ' G' : 'SOLD OUT')
    }
    addTap(250, y + 40, 42, 30, () => setQty(1))
    addTap(294, y + 40, 42, 30, () => setQty(5))
  }
  addTap(28, y, 220, 72, () => startBuy(it, it.kind === 'berry' ? (u.qty[it.id] || 1) : 1))
  u.rows.push(row)
}

// tapping a row on the BAG tab: berries and treats feed the lead at once; tools open the picker
function buildBagRow(u, it, y) {
  const n = bagCountOf(it)
  mkTextS(262, y + 4, 84, 26, 17, WHITE, align.RIGHT, 'x' + n)
  if (it.kind === 'berry' || it.kind === 'treat') {
    mkRect(292, y + 42, 54, 22, 0x4a4466, 11)
    mkText(292, y + 42, 54, 22, 12, LILAC, align.CENTER_H, 'PICK')
    addTap(288, y + 38, 62, 30, () => openWristPicker(it, 'feed'))
    addTap(28, y, 258, 72, () => useBagFeed(it, leadMon()))
  } else {
    addTap(28, y, 334, 72, () => bagUse(it))
  }
}

// startBuy: opens the lazy confirm panel (tap BUY to pay, CANCEL or outside to close)
function startBuy(it, qty) {
  const u = screen.ui
  if (shopLeft(it) < qty) {
    if (it.kind === 'berry' && qty > 1 && shopLeft(it) > 0) return toast('Only ' + shopLeft(it) + ' left today: buy x1 or fewer', GOLD)
    return toast(it.name + ' is sold out for today', GOLD)
  }
  if (!u.confirm) {
    buildShopConfirmOverlay()
    raiseTouchLayer()
  }
  const o = u.confirm
  const cost = it.price * qty
  setSrc(o.icon, itemSrc(it))
  setText(o.name, it.name + (qty > 1 ? '  x' + qty : ''))
  o.afford = (st.gold || 0) >= cost
  setText(o.line, o.afford ? 'Buy for ' + cost + ' gold?\nYou have ' + fmt(st.gold || 0) + ' gold.' : 'Costs ' + cost + ' gold.\nYou only have ' + fmt(st.gold || 0) + '.')
  setTextColor(o.line, o.afford ? LILAC : RED)
  setText(o.buyLabel, o.afford ? 'BUY' : 'NEED GOLD')
  setTextColor(o.buyLabel, o.afford ? WHITE : 0xffb0b0)
  setRect(o.buyBg, { color: o.afford ? 0x3fbf5a : 0x4a4466 })
  o.item = it
  o.qty = qty
  o.ws.forEach((w) => setVisible(w, true))
  o.open = true
}

// lazy confirm overlay (built the first time a row is tapped; same pattern as the Book filter)
function buildShopConfirmOverlay() {
  const ui = screen.ui
  const o = (ui.confirm = { ws: [], open: false, item: null, qty: 1, afford: false })
  const add = (w) => {
    o.ws.push(w)
    return w
  }
  add(mkRect(0, 0, W, H, INK, 0))
  add(mkArt(20, 20, 'pnl_big'))
  add(mkTextS(30, 34, W - 60, 30, 24, GOLD, align.CENTER_H, 'CONFIRM'))
  o.icon = add(mkImg(CX - 24, 82, itemSrc(SHOP_ITEMS[0])))
  o.name = add(mkTextS(40, 142, W - 80, 32, 22, WHITE, align.CENTER_H, ''))
  o.line = add(mkTextS(50, 184, W - 100, 56, 16, LILAC, align.CENTER_H, ''))
  o.buyBg = add(mkRect(44, 286, 140, 46, 0x3fbf5a, 14))
  o.buyLabel = add(mkText(44, 286, 140, 46, 19, WHITE, align.CENTER_H, 'BUY'))
  add(mkRect(206, 286, 140, 46, 0x4a4466, 14))
  add(mkText(206, 286, 140, 46, 19, WHITE, align.CENTER_H, 'CANCEL'))
  add(mkText(30, 394, W - 60, 18, 13, DIM, align.CENTER_H, 'tap outside to cancel'))
  o.ws.forEach((w) => setVisible(w, false))
}
function closeShopConfirm() {
  const o = screen.ui.confirm
  if (!o) return
  o.ws.forEach((w) => setVisible(w, false))
  o.open = false
}
function shopConfirmTap(x, y) {
  const o = screen.ui.confirm
  if (!o || !o.open) return
  if (x >= 44 && x < 184 && y >= 286 && y < 332) {
    doBuy(o.item, o.qty)
    return
  }
  if (x >= 206 && x < 346 && y >= 286 && y < 332) {
    closeShopConfirm()
    return
  }
  if (x < 20 || x >= W - 20 || y < 20 || y >= H - 20) closeShopConfirm()
}
function doBuy(it, qty) {
  const cost = it.price * qty
  // close the panel first so the toast is not hidden behind it
  if ((st.gold || 0) < cost) { closeShopConfirm(); return toast('Not enough gold: win battles and claim goals', RED) }
  if (shopLeft(it) < qty) { closeShopConfirm(); return toast(it.name + ': only ' + shopLeft(it) + ' left today', GOLD) }
  if (it.kind !== 'berry' && it.kind !== 'charm' && bagCount(it.id) + qty > BAG_CAP) { closeShopConfirm(); return toast('Your bag is full of ' + it.name, GOLD) }
  st.gold -= cost
  const s = syncShop()
  s.bought[it.id] = (s.bought[it.id] || 0) + qty
  if (it.kind === 'berry') st.berries[it.id] = (st.berries[it.id] || 0) + qty
  else if (it.kind === 'charm') st.charms += qty
  else bagAdd(it.id, qty)
  buzz('mid', 'other')
  shopRefresh('+' + qty + ' ' + it.name + '   -' + cost + ' gold', GOLD)
}

// save and rebuild the same tab/page in place (no slide), then show a toast
function shopRefresh(msg, color) {
  const tab = screen.tab
  const page = screen.page
  save()
  goto('shop', { tab, page }, 0)
  if (msg) toast(msg, color || GOLD)
}

// use one item from the BAG tab
function bagUse(it) {
  if (bagCountOf(it) <= 0) return
  if (it.kind === 'charm') return toast('Charms are used when you press CATCH in a battle', GOLD)
  if (it.id === 'lure') {
    if (lureActive()) return toast('A Lure is already working: ' + Math.max(1, Math.ceil((st.lureUntil - now()) / 60000)) + ' min left', GOLD)
    if (!bagTake('lure', 1)) return
    st.lureUntil = now() + LURE_MS
    buzz('mid', 'other')
    return shopRefresh('Lure set: rares x' + LURE_RARE_MULT + ' for ' + Math.round(LURE_MS / 60000) + ' min', GOLD)
  }
  if (it.id === 'incubator') {
    if (!st.egg) return toast('No egg to incubate: walk ' + fmt(EGG_FIND_STEPS) + ' steps in a day to find one', GOLD)
    if (st.egg.inc) return toast('Your egg is already in the incubator', GOLD)
    if (!bagTake('incubator', 1)) return
    st.egg.inc = true
    if (st.egg.steps > eggGoal()) st.egg.steps = eggGoal()
    buzz('mid', 'other')
    return shopRefresh('Incubator: the egg now hatches at ' + fmt(eggGoal()) + ' steps', GOLD)
  }
  if (it.id === 'xpcandy') {
    if (xpCandyLeft() <= 0) return toast('XP Candy limit reached: ' + XP_CANDY_PER_DAY + ' a day', GOLD)
    const can = teamOrder().filter((m) => m.lv < MAX_LV)
    if (!can.length) return toast('Everyone is already Lv ' + MAX_LV, GOLD)
    return openWristPicker(it, 'xpcandy')
  }
  if (it.id === 'herb') {
    if (!st.mons.some((m) => m.ko)) return toast('No worn-out Wristlings: REST on the den heals for free', GOLD)
    return openWristPicker(it, 'herb')
  }
}

// feed one berry or treat to a chosen Wristling from the BAG tab
function useBagFeed(it, m) {
  if (!m) return
  const res = feedMon(m, it, it.kind === 'berry' ? 'berry' : 'treat')
  if (res === 'none') return shopRefresh()
  if (res === 'full') return toast(SPECIES[m.sp].name + ' is full!', ORANGE)
  let msg = SPECIES[m.sp].name + (res === 'fav' ? ' loves its favourite!' : ' ate the ' + it.name + (it.xp ? '  +' + it.xp + ' XP' : ''))
  if (st.pendingEvo.indexOf(m.id) >= 0) msg += '  ·  ready to evolve!'
  if (res === 'fav') buzz('strong', 'other')
  else buzz('light', 'other')
  shopRefresh(msg, res === 'fav' ? PINK : GOLD)
}

// --- Wristling picker overlay (reusable: feed someone else, XP Candy, Revive Herb) ---
const PICK_ROW_Y = 84
const PICK_ROW_H = 76
const PICK_ROWS = 3

function buildWristPickerOverlay() {
  const ui = screen.ui
  const o = (ui.picker = { ws: [], open: false, rows: [], mode: '', item: null, list: [], page: 0, pages: 1 })
  const add = (w) => {
    o.ws.push(w)
    return w
  }
  add(mkRect(0, 0, W, H, INK, 0))
  add(mkArt(20, 20, 'pnl_big'))
  add(mkTextS(30, 28, W - 60, 30, 23, GOLD, align.CENTER_H, 'PICK A WRISTLING'))
  o.sub = add(mkText(30, 58, W - 60, 20, 13, LILAC, align.CENTER_H, ''))
  for (let i = 0; i < PICK_ROWS; i++) {
    const y = PICK_ROW_Y + i * PICK_ROW_H
    const row = { y }
    row.bg = add(mkArt(28, y, 'pnl_row'))
    row.img = add(mkImg(38, y + 4, 'mon/' + STARTERS[0] + '_s.png'))
    row.name = add(mkTextS(108, y + 4, 150, 28, 18, WHITE, align.LEFT, ''))
    row.lv = add(mkText(238, y + 4, 108, 28, 15, LILAC, align.RIGHT, ''))
    row.info = add(mkText(108, y + 32, 238, 26, 13, LILAC, align.LEFT, ''))
    o.rows.push(row)
  }
  add(mkArt(50, 312, 'btn_prev'))
  o.pager = add(mkTextS(130, 312, 130, 50, 18, LILAC, align.CENTER_H, ''))
  add(mkArt(260, 312, 'btn_next'))
  add(mkArt(95, 372, 'btn_back'))
  o.ws.forEach((w) => setVisible(w, false))
}

function openWristPicker(it, mode) {
  const u = screen.ui
  if (!u.picker) {
    buildWristPickerOverlay()
    raiseTouchLayer()
  }
  const o = u.picker
  let list
  if (mode === 'feed') list = teamOrder()
  else if (mode === 'xpcandy') list = teamOrder().filter((m) => m.lv < MAX_LV)
  else list = st.mons.filter((m) => m.ko).sort((a, b) => b.lv - a.lv)
  if (!list.length) {
    return toast(mode === 'herb' ? 'No worn-out Wristlings' : 'No one who can use it', GOLD)
  }
  o.mode = mode
  o.item = it
  o.list = list
  o.page = 0
  o.ws.forEach((w) => setVisible(w, true))
  o.open = true
  updateWristPicker()
}

function updateWristPicker() {
  const o = screen.ui.picker
  if (!o) return
  const pages = Math.max(1, Math.ceil(o.list.length / PICK_ROWS))
  o.pages = pages
  o.page = clamp(o.page, 0, pages - 1)
  let sub = ''
  if (o.mode === 'feed') sub = 'Feed ' + o.item.name + ' to...'
  else if (o.mode === 'xpcandy') sub = '+' + XP_CANDY_XP + ' XP  ·  ' + xpCandyLeft() + ' left today'
  else if (o.mode === 'herb') sub = 'Revive a worn-out Wristling'
  setText(o.sub, sub)
  setText(o.pager, (o.page + 1) + ' / ' + pages)
  for (let i = 0; i < PICK_ROWS; i++) {
    const row = o.rows[i]
    const m = o.list[o.page * PICK_ROWS + i]
    if (!m) {
      ;[row.bg, row.img, row.name, row.lv, row.info].forEach((w) => setVisible(w, false))
      continue
    }
    const s = SPECIES[m.sp]
    const mx = maxHp(m)
    ;[row.bg, row.img, row.name, row.lv, row.info].forEach((w) => setVisible(w, true))
    setSrc(row.img, 'mon/' + m.sp + '_s.png')
    setText(row.name, s.name)
    setText(row.lv, 'Lv ' + m.lv)
    let info
    if (o.mode === 'feed') info = 'HP ' + hpShown(m.hp) + '/' + mx + '   FOOD ' + Math.round(m.full) + '   JOY ' + Math.round(m.joy)
    else if (o.mode === 'xpcandy') info = 'XP ' + (m.lv >= MAX_LV ? 'MAX' : Math.floor((m.xp / xpNext(m.lv)) * 100) + '%') + '   HP ' + hpShown(m.hp) + '/' + mx
    else info = 'WORN OUT   HP ' + hpShown(m.hp) + '/' + mx
    setText(row.info, info)
    setTextColor(row.info, o.mode === 'herb' ? RED : LILAC)
  }
}

function closeWristPicker() {
  const o = screen.ui.picker
  if (!o) return
  o.ws.forEach((w) => setVisible(w, false))
  o.open = false
}

function wristPickTap(x, y) {
  const o = screen.ui.picker
  if (!o || !o.open) return
  for (let i = 0; i < PICK_ROWS; i++) {
    const ry = o.rows[i].y
    if (x >= 28 && x < 362 && y >= ry && y < ry + 72) {
      const m = o.list[o.page * PICK_ROWS + i]
      if (m) pickWrist(m)
      return
    }
  }
  if (y >= 312 && y < 362) {
    if (x >= 50 && x < 130 && o.pages > 1) { o.page = (o.page + o.pages - 1) % o.pages; updateWristPicker(); return }
    if (x >= 260 && x < 340 && o.pages > 1) { o.page = (o.page + 1) % o.pages; updateWristPicker(); return }
  }
  if (x >= 95 && x < 295 && y >= 372 && y < 422) { closeWristPicker(); return }
  if (x < 20 || x >= W - 20 || y < 20 || y >= H - 20) closeWristPicker()
}

function pickWrist(m) {
  const o = screen.ui.picker
  if (!o) return
  const mode = o.mode
  const it = o.item
  closeWristPicker()
  if (mode === 'feed') return useBagFeed(it, m)
  const s = SPECIES[m.sp]
  if (mode === 'xpcandy') {
    if (bagCount('xpcandy') <= 0) return shopRefresh()
    if (xpCandyLeft() <= 0) return toast('XP Candy limit reached: ' + XP_CANDY_PER_DAY + ' a day', GOLD)
    bagTake('xpcandy', 1)
    useXpCandy()
    const before = m.lv
    gainXp(m, XP_CANDY_XP)
    buzz('mid', 'other')
    return shopRefresh(s.name + ' +' + XP_CANDY_XP + ' XP' + (m.lv > before ? '  ·  Lv ' + m.lv : '') + '  (' + xpCandyLeft() + ' left today)', GOLD)
  }
  if (mode === 'herb') {
    if (bagCount('herb') <= 0) return shopRefresh()
    if (!m.ko) return toast(s.name + ' is not worn out', GOLD)
    bagTake('herb', 1)
    m.ko = false
    const mx = maxHp(m)
    if (m.hp < mx * REVIVE_AT) m.hp = Math.ceil(mx * REVIVE_AT)
    buzz('strong', 'other')
    return shopRefresh(s.name + ' is back on its feet!', GREEN)
  }
}

// ---------- settings (swipe up on the den) ----------
// Two pages of thin rows (pnl_row_s), swipe left or right (or tap the dots).
const SETTING_ROWS = [
  { key: 'compassDial', label: 'Compass dial', sub: 'shows where you face', cat: 'other' },
  { key: 'vibBattle', label: 'Battle vibration', sub: 'hits and knockouts', cat: 'battle' },
  { key: 'vibCatch', label: 'Catch vibration', sub: 'countdown and wobbles', cat: 'catch' },
  { key: 'vibOther', label: 'Other vibration', sub: 'taps, feeding, evolving', cat: 'other' }
]
// Page 1: How to play, Compass dial, Battle vibration.
// Page 2: Catch vibration, Other vibration, Reset game.
const SETTING_GUIDE = { type: 'guide', label: 'How to play', sub: 'opens the guide' }
const SETTING_RESET = { type: 'reset', label: 'Reset game', sub: 'erases every Wristling' }
function settingRow(key) {
  for (const r of SETTING_ROWS) if (r.key === key) return r
  return null
}
function settingPages() {
  return [
    [SETTING_GUIDE, settingRow('compassDial'), settingRow('vibBattle')],
    [settingRow('vibCatch'), settingRow('vibOther'), SETTING_RESET]
  ]
}

function buildSettings(arg) {
  const u = screen.ui
  const page = arg && arg.page ? 1 : 0
  screen.page = page
  screen.pages = 2
  mkArtC(2, 't_settings')
  const rows = settingPages()[page]
  rows.forEach((r, i) => {
    const y = 64 + i * 64
    mkArt(28, y, 'pnl_row_s')
    if (r.type === 'guide') {
      mkTextS(42, y + 5, 220, 26, 19, WHITE, align.LEFT, r.label)
      mkText(42, y + 29, 220, 20, 13, LILAC, align.LEFT, r.sub)
      mkTextS(308, y, 40, 56, 24, GOLD, align.CENTER_H, '>')
      addTap(28, y, 334, 56, () => goto('guide', 0, 1))
      return
    }
    if (r.type === 'reset') {
      // full reset, like Tap Quest: the first tap asks SURE?, a second tap within
      // RESET_CONFIRM_MS erases the whole game (your settings are kept)
      u.resetLabel = mkTextS(42, y + 5, 210, 26, 19, RED, align.LEFT, r.label)
      u.resetSub = mkText(42, y + 29, 210, 20, 13, LILAC, align.LEFT, r.sub)
      u.confirmUntil = 0
      u.reset = mkArtButton(258, y + 6, 'btn_reset', () => {
        const t = now()
        if (!u.confirmUntil || t > u.confirmUntil) {
          u.confirmUntil = t + RESET_CONFIRM_MS
          setArtButton(u.reset, true, 'btn_sure')
          setText(u.resetLabel, 'TAP AGAIN!')
          setText(u.resetSub, 'to erase everything')
          return
        }
        resetGame()
      })
      return
    }
    mkTextS(42, y + 5, 210, 26, 19, WHITE, align.LEFT, r.label)
    mkText(42, y + 29, 210, 20, 13, LILAC, align.LEFT, r.sub)
    const on = st.settings[r.key] !== false
    mkArtButton(258, y + 6, on ? 'tgl_on' : 'tgl_off', () => {
      st.settings[r.key] = !on
      save()
      goto('settings', { page }, 0)
      // a little buzz so you feel it is back on
      if (!on) buzz('mid', r.cat)
    })
  })
  // page dots (the same on both pages); tap or swipe to change page
  for (let i = 0; i < 2; i++) {
    const x = CX - 16 + i * 22
    mkRect(x, 268, 10, 10, i === page ? GOLD : 0x4a4466, 5)
    addTap(x - 10, 256, 30, 34, () => { if (i !== page) goto('settings', { page: i }) })
  }
  mkArtButton(95, 370, 'btn_back', () => home())
}

// the SURE? state runs out after a few seconds (called every tick on this screen)
function tickSettings(t) {
  const u = screen.ui
  if (u.confirmUntil && t > u.confirmUntil) {
    u.confirmUntil = 0
    setArtButton(u.reset, true, 'btn_reset')
    setText(u.resetLabel, 'Reset game')
    setText(u.resetSub, 'erases every Wristling')
  }
}

// A full wipe: every Wristling, item, track and the book. Only settings stay.
function resetGame() {
  const keep = st.settings
  st = freshState()
  st.settings = keep
  notices.length = 0
  pendingToasts = []
  badgePage = 0
  save()
  goto('starter')
  toast('NEW GAME', WHITE)
}

// ---------- guide (swipe left on the den) ----------
// KEEP THIS UP TO DATE: every rule shown here is built from the constants and
// data the game itself uses, so tuning a number updates the guide. When you add
// or change a mechanic, add or change its page here too.
function pct(x) {
  return Math.round(x * 100) + '%'
}

// a real-life condition in a few words, for the guide (no creature names: those are
// for the book, once you have met them)
function guideCond(c) {
  if (c === 'rain') return 'Rainy or stormy days (watch forecast)'
  if (c === 'sun') return 'Sunny days, in daylight'
  if (c === 'kcal') return 'After you burn ' + fmt(KCAL_SPAWN) + ' kcal in a day'
  if (c === 'weekend') return 'Weekend afternoons (Sat / Sun 12:00 - 18:00)'
  if (c === 'mist') return 'Fog or haze, or nights after ' + fmt(MIST_NIGHT_STEPS) + ' steps'
  if (c === 'north') return 'Watch pointing NORTH when you explore'
  if (c === 'dawn') return 'Watch pointing EAST, 05:00 - 09:00'
  if (c === 'compass') return 'Any time with a compass; in battle, face where it points'
  if (c === 'dusk') return 'Watch pointing WEST, ' + DUSK_HOURS[0] + ':00 - ' + DUSK_HOURS[1] + ':00'
  if (c === 'south') return 'Watch pointing SOUTH, ' + NOON_HOURS[0] + ':00 - ' + NOON_HOURS[1] + ':00'
  if (c === 'spin') return 'Turn a full circle on the den, then explore'
  if (c === 'steady') return 'Hold the watch still one way, then explore'
  if (c === 'battery') return 'Watch battery under ' + LOW_BATTERY + '%'
  if (c === 'halloween') return HALLOWEEN[0][1] + ' ' + MONTHS[HALLOWEEN[0][0] - 1] + ' - ' + HALLOWEEN[1][1] + ' ' + MONTHS[HALLOWEEN[1][0] - 1]
  if (c === 'december') return 'In December'
  if (c === 'easter') return 'Easter week (Western or Orthodox)'
  if (c === 'newyear') return 'New Year, ' + dateRange(NEWYEAR)
  if (c === 'valentine') return 'Valentine\'s, ' + dateRange(VALENTINE)
  if (c === 'midsummer') return 'Midsummer nights, ' + dateRange(MIDSUMMER)
  if (c === 'friday13') return 'Any Friday the 13th'
  return c
}

// All real-life conditions in one scrollable section
function realWorldPages() {
  const conds = []
  for (const id of BOOK) if (SPECIES[id].cond && !PRE[id] && conds.indexOf(SPECIES[id].cond) < 0) conds.push(SPECIES[id].cond)
  return [{
    title: 'REAL-WORLD ONES',
    text:
      'Some Wristlings only come out while something is true where you are (' + COND_WEIGHT + 'x as likely then):\n\n' +
      conds.map((c) => '- ' + guideCond(c)).join('\n') +
      '\n\nTap one in the BOOK to see its rule.'
  }]
}

// "Most evolve twice: at Lv 12-16, then again at Lv 28." (built from the data)
function evoStepsText() {
  const first = BOOK.filter((id) => SPECIES[id].evo && !PRE[id]).map((id) => SPECIES[id].evoLv)
  const second = BOOK.filter((id) => SPECIES[id].evo && PRE[id]).map((id) => SPECIES[id].evoLv)
  if (!second.length) return ''
  const range = (a) => (Math.min(...a) === Math.max(...a) ? String(a[0]) : Math.min(...a) + '-' + Math.max(...a))
  return 'Most evolve twice: at Lv ' + range(first) + ', then again at Lv ' + range(second) + '.\n'
}

function guidePages() {
  return [
    {
      title: 'WELCOME',
      text:
        'Wristlings live on your wrist.\n\n' +
        'Walk to earn TRACKS. Spend a track on EXPLORE to meet a wild Wristling, then battle it, catch it, feed it and help it evolve.\n\n' +
        'Drag up or down to scroll this guide. Swipe RIGHT to go back. In the BOOK, GOALS and the SHOP / BAG, swipe left or right to turn pages.\n\n' +
        'Swipe UP on the den for SETTINGS: this guide (How to play), the compass dial, vibrations and reset. You can also add the Wristlings widget to your watch.'
    },
    {
      title: 'THE DEN',
      text:
        'EXPLORE spends a track to meet a wild one (DREAM! when a dream visitor waits).\n\n' +
        'Bottom row: REST heals your party, TEAM, BOOK and TRAIN.\n\n' +
        'Top: purple star = GOALS, gold coin = SHOP, green dial = compass (turn it on or off in SETTINGS). The green dial points the way you face.\n\n' +
        'Tap the egg when it glows. Swipe LEFT for your BAG and treats, RIGHT for the weekly boss, UP for SETTINGS (How to play is the first row).'
    },
    {
      title: 'WALKING',
      text:
        '1 TRACK every ' + fmt(STEPS_PER_TRACK) + ' steps (max ' + TRACK_CAP + ' saved, so spend them!).\n' +
        'A free track every ' + FREE_TRACK_MIN + ' minutes.\n\n' +
        '1 berry every ' + fmt(STEPS_PER_BERRY) + ' steps.\n' +
        '1 charm every ' + fmt(STEPS_PER_CHARM) + ' steps.\n' +
        'Wins pay ' + WIN_GOLD_MIN + '-' + WIN_GOLD_MAX + ' gold and can also drop a berry (' + pct(BERRY_DROP) + ') or a charm (' + pct(CHARM_DROP) + ').\n\n' +
        'Steps count from midnight, like your watch.'
    },
    {
      title: 'HEART & SLEEP',
      text:
        'TRAIN: minutes today with your pulse well above resting become XP for your LEAD (other party members get half). Each minute = ' + TRAIN_XP_BASE + ' + lead level XP, up to ' + TRAIN_XP_CAP_MIN + ' min/day.\n\n' +
        'SLEEP: ' + GOOD_SLEEP_MIN / 60 + 'h or more fully heals the team and adds JOY. A night of ' + DREAM_SLEEP_MIN / 60 + 'h+ can bring a rare DREAM VISITOR in the morning (' + pct(DREAM_CHANCE) + ' chance; sure after ' + DREAM_PITY_NIGHTS + ' dry nights).'
    },
    {
      title: 'TURN ORDER',
      text:
        'Pick a move, then both sides act:\n\n' +
        '1. GUARD always goes first.\n' +
        '2. Otherwise the FASTER one goes first (SPD in its details).\n' +
        '3. Same speed: coin flip.\n\n' +
        'Your battle panel says FIRST or SECOND (SAME SPD if tied).\n' +
        'If your first hit knocks it out, it never attacks.\n' +
        'SWAP and failed CATCH: the enemy attacks. RUN always works.'
    },
    {
      title: 'BATTLE SCREEN',
      text:
        'Top: the wild one. Middle: yours, with FIRST / SECOND.\n\n' +
        'TAP THE WILD ONE to compare HP, ATK, DEF and SPD (green = better); it shows its stats once you have caught that species. TAP YOURS to see its moves in detail.\n\n' +
        'Move buttons say STRONG / WEAK.'
    },
    {
      title: 'MOVES',
      text:
        'Buttons: 1 main attack, 2 another element (if it has one), 3 GUARD / BREATHER.\n\n' +
        'Weak: ' + MOVES.ember.pow + ' power, never miss.\n' +
        'Strong: ' + MOVES.flare.pow + ' power, ' + MOVES.flare.acc + '% hit.\n' +
        'BUMP: no element, never resisted.\n' +
        'GUARD: next hit does ' + pct(GUARD_TAKEN) + '.\n' +
        'BREATHER: heals ' + pct(REST_HEAL) + ' (LONG NAP ' + pct(MOVES.nap.heal) + '), ' + RESTS_PER_BATTLE + 'x a battle.\n' +
        'Own element: x' + SAME_ELEMENT_BONUS + '. Crit: 1 in ' + Math.round(1 / CRIT_CHANCE) + ', x' + CRIT_MULT
    },
    { title: 'ELEMENTS', chart: true },
    {
      title: 'STATUS',
      text:
        'BURN: loses ' + pct(BURN_DMG) + ' of its HP after each of its moves, for ' + BURN_TURNS + ' turns.\n' +
        'FREEZE: skips its next turn.\n' +
        'SLEEP: skips ' + SLEEP_TURNS[0] + ' to ' + SLEEP_TURNS[1] + ' turns.\n\n' +
        'Some FIRE moves can burn and some ICE moves can freeze. FIRE ones never burn, ICE ones never freeze.\n\n' +
        'One status at a time. Swapping out clears it.'
    },
    {
      title: 'WEATHER',
      text:
        'Battles use today\'s forecast:\n' +
        Object.keys(WEATHER).map((w) => weatherLine(w)).join('\n')
    },
    {
      title: 'CATCHING',
      text:
        'Tap CATCH (uses a charm). After 3-2-1-GO, tap when the rings meet.\n\n' +
        'Chance: ' + pct(CATCH_BASE) + ' + up to ' + pct(CATCH_HP) + ' for lost HP + ' + pct(CATCH_PERFECT) + ' PERFECT / ' + pct(CATCH_GOOD) + ' GOOD (max ' + pct(CATCH_MAX) + ').\n' +
        'UNCOMMON x' + RARITY.uncommon.mult + ', RARE x' + RARITY.rare.mult + ' (faster ring).\n' +
        'Over ' + CATCH_OVERLEVEL + ' levels above your lead: -' + pct(CATCH_OVERLEVEL_PENALTY) + '.\n\n' +
        'Chip HP with BUMP first.'
    },
    {
      title: 'TEAM',
      text:
        'Up to ' + PARTY_MAX + ' fight in your PARTY; the LEAD goes first. TEAM has 3 saved parties (tap the tabs) and 3 slots: + adds a caught one from your Book; ALL lists everyone.\n\n' +
        'Win: the one that won gets full XP, other standing party members half.\n\n' +
        'Worn out? The next one jumps in. A worn-out one cannot fight until it is back to ' + pct(REVIVE_AT) + ' HP.\n' +
        'Out of battle they heal ' + pct(HP_REGEN_PER_MIN * 60) + ' of HP an hour. Tap REST on the den (free, ' + (REST_COOLDOWN_MS / 3600000) + 'h cooldown) to heal your party by ' + pct(DEN_REST_HEAL) + ' of max HP and revive worn-out ones.\n\n' +
        'Extras can be RELEASED from their details for 1 berry and ' + RELEASE_GOLD + ' gold (your Book keeps them).'
    },
    {
      title: 'CARE',
      text:
        'FOOD drops ' + FULL_DECAY_PER_HOUR + ' an hour for your active PARTY (the rest, in other saved parties or on the bench, do not get hungry). Below ' + HUNGRY_BELOW + ' = HUNGRY: -' + pct(MOOD_EFFECT) + ' power.\n' +
        'JOY ' + HAPPY_FROM + '+ = HAPPY: +' + pct(MOOD_EFFECT) + ' power.\n\n' +
        'Each species has a FAVOURITE berry: +' + FAV_FULL_BONUS + ' food, +' + FAV_JOY_BONUS + ' joy extra (berries only). Feeding also heals ' + pct(FEED_HEAL) + ' HP (even when FOOD is full).\n\n' +
        'TREATS are extra: the FEED screen (swipe for the TREATS page) or a tap in the BAG feeds them. ' +
        TREATS.map((t) => t.name + ': ' + treatSub(t)).join('; ') + '.'
    },
    {
      title: 'EVOLVING',
      text:
        evoStepsText() + '\n' +
        'Evolving needs the right level AND ' + EVOLVE_JOY + '+ JOY.' +
        (BOOK.some((id) => SPECIES[id].evoPai)
          ? ' A few also need ' + Math.min(...BOOK.filter((id) => SPECIES[id].evoPai).map((id) => SPECIES[id].evoPai)) + '+ weekly PAI (the book says which).'
          : '') +
        (BOOK.some((id) => SPECIES[id].evoSteps) ? ' One must walk ' + fmt(Math.min(...BOOK.filter((id) => SPECIES[id].evoSteps).map((id) => SPECIES[id].evoSteps))) + ' steps as your lead.' : '')
    },
    {
      title: 'WHEN & WHERE',
      text:
        'NIGHT: some Wristlings only come out from 20:00 to 06:00, and all SHADOW ones are 3x as likely then.\n\n' +
        'EVOLVED forms show up wild once your lead is Lv ' + WILD_EVOLVED_LV + '+, fully evolved ones from Lv ' + WILD_FINAL_LV + '+.'
    },
    {
      title: 'RARE ONES',
      text: 'Each RARE one comes only at its moment:\n' + RARES.map((r) => '- ' + r.guide).join('\n') + '\nThen in ' + pct(Math.min(...RARES.map((r) => r.chance))) + ' - ' + pct(Math.max(...RARES.map((r) => r.chance))) + ' of explores.\n\nDREAM VISITOR: ' + DREAM_SLEEP_MIN / 60 + 'h+ sleep, ' + pct(DREAM_CHANCE) + ' each morning.'
    },
    {
      title: 'LEGENDS',
      text:
        'Two LEGENDS, one of each per player:\n\n' +
        '- one after the game has counted ' + fmt(LEGEND_STEPS) + ' of your steps\n' +
        '- one after a ' + STREAK_DAYS + '-day streak of ' + fmt(STREAK_STEPS) + '+ steps a day (miss a day and the streak starts again)\n\n' +
        'Then they appear in ' + pct(LEGEND_CHANCE) + ' of explores. Their book pages show your progress.'
    },
    ...realWorldPages(),
    {
      title: 'EGGS',
      text:
        'Walk ' + fmt(EGG_FIND_STEPS) + ' steps in a day to find an EGG (one a day). It sits next to your lead on the den.\n\n' +
        'It hatches after you walk ' + fmt(EGG_HATCH_STEPS) + ' more steps: tap it when it glows. Usually it is one you have not caught yet. Rare and seasonal ones never hatch.\n\n' +
        'Eggs won while you carry one wait their turn. An INCUBATOR from the shop halves the steps for the egg you carry.'
    },
    {
      title: 'BOOK REWARDS',
      text:
        'Creatures caught:\n' +
        MILESTONES.map((x) => x[0] + ': ' + x[1] + ' charms' + (x[2] ? ', ' + x[2] + ' gold' : '') + (x[3] ? ', an EGG' : '')).join('\n') + '\n\n' +
        'A BADGE for each of the ' + BADGES.length + ' categories you complete: ' + BADGE_CHARMS + ' charms, ' + BADGE_GOLD + ' gold. See the last book page.'
    },
    {
      title: 'GOALS & BADGES',
      text:
        'Purple star on the den = GOALS. Daily resets at midnight; weekly on Monday. Finish one, then tap it to claim its charms, berries or gold.\n\n' +
        'Daily: ' + DAILY_GOALS.map((g) => g.text).join('; ') + '.\n' +
        'Weekly: ' + WEEKLY_GOALS.map((g) => g.text).join('; ') + '.\n\n' +
        'BADGES (third tab): ' + badgeTotals().total + ' badges on ' + BADGE_TRACKS.length + ' tracks (battles, catches, steps, goals, bosses, eggs, evolutions, elements). Gold pips = reached.'
    },
    {
      title: 'WEEKLY BOSS',
      text:
        'Swipe RIGHT on the den. A new boss every Monday, starting at Lv ' + BOSS_MIN_LV + '. It gains a level for every ' + fmt(BOSS_STEPS_PER_LV) + ' steps you walk that week: fight it early, or walk more for a bigger reward.\n\n' +
        'It has ' + Math.round((BOSS_HP_MULT - 1) * 100) + '% more HP and cannot be caught. Beat it once a week for charms, Gold Berries, ' + BOSS_GOLD + ' gold, and an EGG from Lv ' + BOSS_EGG_LV + '.'
    },
    {
      title: 'SHOP & BAG',
      text:
        'GOLD comes from wins (' + WIN_GOLD_MIN + '-' + WIN_GOLD_MAX + '), daily goals (' + DAILY_GOALS.map((g) => g.reward.gold).join('/') + '), the weekly boss (' + BOSS_GOLD + ') and releasing Wristlings (' + RELEASE_GOLD + ').\n\n' +
        'Gold coin on the den = SHOP. Swipe LEFT on the den = BAG. Red Berry and Charm are always in stock; the other ' + (dailyStock().length - 2) + ' change daily. Buying asks to confirm; x1 / x5 for berries.\n\n' +
        'BAG: tap a berry or treat to feed your lead, or PICK for someone else. Lure: rares x' + LURE_RARE_MULT + ' for ' + Math.round(LURE_MS / 60000) + ' min. XP Candy: +' + XP_CANDY_XP + ' XP (' + XP_CANDY_PER_DAY + '/day). Revive Herb cures a worn-out one. Incubator halves the egg steps.'
    },
    {
      title: 'TIPS',
      text:
        '- Check the move hints: STRONG / WEAK.\n' +
        '- SWAP to one that resists the enemy: it takes the free hit.\n' +
        '- Finish enemies before they use BREATHER (they do below ' + pct(AI_REST_BELOW) + ' HP).\n' +
        '- HAPPY vs HUNGRY is a ' + pct(MOOD_EFFECT * 2) + ' swing: keep everyone fed.\n' +
        '- Save charms for species you do not have yet.\n' +
        '- In the BOOK, tap any creature to see where to find it.\n' +
        '- In the BOOK, tap the FILTER line to filter by element, rarity, caught or missing.'
    }
  ]
}

// Ask the UI engine for the real wrapped height so sections stack seamlessly.
function textHeight(text, w, size, min) {
  try {
    const r = getTextLayout(String(text), { text_size: size, text_width: w, wrapped: 1 })
    if (r && typeof r.height === 'number' && r.height > 0) return Math.ceil(r.height) + 4
  } catch (e) {
    // fall through to the estimate
  }
  const s = fitSize(text, w, 100000, size, min)
  const perLine = Math.max(1, Math.floor(w / (s * CHAR_W)))
  let lines = 0
  for (const para of String(text).split('\n')) lines += Math.max(1, Math.ceil(para.length / perLine))
  return Math.max(24, Math.ceil(lines * s * LINE_H) + 6)
}
function chartText() {
  const lines = Object.keys(ELEMENTS).map((el) => ELEMENTS[el].name + ' beats ' + STRONG[el].map((x) => ELEMENTS[x].name).join(' '))
  lines.push('', 'Beats = x' + SUPER_MULT + ' damage. The same element, or one that beats yours = x' + WEAK_MULT)
  return lines.join('\n')
}
function guideText() {
  const parts = []
  for (const p of guidePages()) {
    parts.push(p.title)
    parts.push(p.chart ? chartText() : p.text)
  }
  return parts.join('\n\n')
}

// Guide: fixed chrome + fixed row pool. Only row content/style changes on scroll;
// no background/title/button/widget movement.
function guideWrap(text, w, size) {
  const perLine = Math.max(1, Math.floor(w / (size * CHAR_W)))
  const out = []
  for (const para of String(text).split('\n')) {
    if (para === '') { out.push(''); continue }
    let line = ''
    for (const word of para.split(' ')) {
      if (!word) continue
      const next = line ? line + ' ' + word : word
      if (next.length <= perLine) { line = next; continue }
      if (line) out.push(line)
      if (word.length > perLine) {
        let i = 0
        while (i + perLine < word.length) { out.push(word.slice(i, i + perLine)); i += perLine }
        line = word.slice(i)
      } else line = word
    }
    out.push(line)
  }
  return out.length ? out : ['']
}

function buildGuideRows() {
  const rows = []
  const pushSpacer = (n) => { for (let i = 0; i < (n || 1); i++) rows.push({ type: 'spacer' }) }
  const pushTitle = (text) => rows.push({ type: 'title', text })
  const pushText = (text, color) => {
    for (const line of guideWrap(text, W - 66, 15)) rows.push({ type: 'text', text: line, color: color || WHITE })
  }
  const pages = guidePages()
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i]
    if (i > 0) pushSpacer(1)
    pushTitle(p.title)
    if (p.chart) {
      for (const el of Object.keys(ELEMENTS)) {
        const beats = STRONG[el].map((x) => ELEMENTS[x].name).join(', ')
        rows.push({ type: 'element', el, text: ELEMENTS[el].name + ' beats ' + beats })
      }
      pushSpacer(1)
      pushText('Beats = x' + SUPER_MULT + ' damage.', GOLD)
      pushText('Same, or beats yours = x' + WEAK_MULT + '.', DIM)
      pushSpacer(1)
      pushText('Some Wristlings have TWO elements: both count, but a hit is never more than one STRONG (x' + SUPER_MULT + ') or one WEAK (x' + WEAK_MULT + '). Moves of either element get the own-element bonus.', WHITE)
    } else {
      pushText(p.text, WHITE)
    }
  }
  pushSpacer(2)
  return rows
}

let guideRowsCache = null
function getGuideRows() {
  if (!guideRowsCache) guideRowsCache = buildGuideRows()
  return guideRowsCache
}
function guideLineStart(g, scroll) {
  return g.lineH ? clamp(Math.floor(scroll / g.lineH), 0, g.maxStart) : 0
}
function updateGuideThumb(g) {
  const trackH = g.viewH - 8
  const total = g.rows.length
  const visible = g.pool.length
  const thumbH = total > visible ? Math.max(24, Math.round(trackH * visible / total)) : trackH
  const ty = g.viewY + 4 + (g.max ? Math.round(g.scroll / g.max * (trackH - thumbH)) : 0)
  setRect(g.thumb, { y: ty, h: thumbH })
}

function setGuideScroll(v) {
  const g = screen.guide
  if (!g) return
  g.scroll = clamp(Math.round(v), 0, g.max)
  const start = guideLineStart(g, g.scroll)
  const rowsChanged = start !== g.lastStart
  g.lastStart = start

  if (rowsChanged) {
    for (let i = 0; i < g.pool.length; i++) {
      const slot = g.pool[i]
      const row = g.rows[start + i]
      if (!row || row.type === 'spacer') {
        setVisible(slot.dot, false)
        setText(slot.text, '')
        continue
      }
      if (row.type === 'title') {
        setVisible(slot.dot, false)
        setTextStyle(slot.text, { x: 28, y: slot.y, w: W - 66, h: 20, align_h: align.LEFT, align_v: align.CENTER_V, text_size: 19, color: GOLD, text: row.text })
        slot.text.t = row.text
      } else if (row.type === 'text') {
        setVisible(slot.dot, false)
        setTextStyle(slot.text, { x: 28, y: slot.y, w: W - 66, h: 20, align_h: align.LEFT, align_v: align.CENTER_V, text_size: 15, color: row.color || WHITE, text: row.text })
        slot.text.t = row.text
      } else if (row.type === 'element') {
        const color = (ELEMENTS[row.el] && ELEMENTS[row.el].color) || WHITE
        setRect(slot.dot, { x: 30, y: slot.y + 3, w: 14, h: 14, radius: 7, color })
        setVisible(slot.dot, true)
        setTextStyle(slot.text, { x: 50, y: slot.y, w: W - 88, h: 20, align_h: align.LEFT, align_v: align.CENTER_V, text_size: 15, color: WHITE, text: row.text })
        slot.text.t = row.text
      }
    }
  }
  updateGuideThumb(g)
}

function animateGuideScroll(deltaLines) {
  const g = screen.guide
  if (!g || !g.max) return
  scrollAnim = { from: g.scroll, to: clamp(g.scroll + deltaLines, 0, g.max), t0: now() }
}

function tickScroll(t) {
  if (screen.name !== 'guide' || !scrollAnim) return
  const p = clamp((t - scrollAnim.t0) / 220, 0, 1)
  setGuideScroll(scrollAnim.from + (scrollAnim.to - scrollAnim.from) * ease(p))
  if (p >= 1) scrollAnim = null
}

function buildGuide() {
  const viewY = 44
  const viewH = 312
  const lineH = 20

  mkTextS(34, 2, W - 68, 38, 27, GOLD, align.CENTER_H, 'GUIDE')

  const rows = getGuideRows()
  const poolSize = Math.floor(viewH / lineH)
  const maxStart = Math.max(0, rows.length - poolSize)
  const g = { scroll: 0, max: maxStart * lineH, maxStart, viewY, viewH, lineH, rows, pool: [], lastStart: 0 }
  screen.guide = g

  for (let i = 0; i < poolSize; i++) {
    const y = viewY + i * lineH
    const row = rows[i]
    const isTitle = !!(row && row.type === 'title')
    const isText = !!(row && row.type === 'text')
    const isElement = !!(row && row.type === 'element')
    const dot = mkRect(30, y + 3, 14, 14, isElement ? ((ELEMENTS[row.el] && ELEMENTS[row.el].color) || WHITE) : WHITE, 7)
    if (!isElement) setVisible(dot, false)
    const text = mkText(
      isElement ? 50 : 28, y, isElement ? W - 88 : W - 66, lineH,
      isTitle ? 19 : 15,
      isTitle ? GOLD : isText ? (row.color || WHITE) : WHITE,
      align.LEFT,
      (isTitle || isText || isElement) ? row.text : '',
      align.CENTER_V
    )
    g.pool.push({ dot, text, y })
  }

  g.track = mkRect(W - 12, viewY + 4, 4, viewH - 8, INK, 2)
  g.thumb = mkRect(W - 12, viewY + 4, 4, viewH - 8, GOLD, 2)
  mkRect(0, viewY + viewH, W, H - (viewY + viewH), BG, 0)
  // opened from SETTINGS (How to play), so BACK returns there
  mkArtButton(Math.round(CX - artSize('btn_back_s')[0] / 2), 374, 'btn_back_s', () => gotoBack('settings', { page: 0 }))

  updateGuideThumb(g)
}

const SCREENS = {
  starter: buildStarter,
  den: buildDen,
  battle: buildBattle,
  catch: buildCatch,
  evolve: buildEvolve,
  notice: buildNotice,
  win: buildWin,
  team: buildTeam,
  detail: buildDetail,
  feed: buildFeed,
  book: buildBook,
  guide: buildGuide,
  goals: buildGoals,
  shop: buildShop,
  settings: buildSettings,
  boss: buildBoss
}

// ---------- input ----------
// A tap fires when the finger lifts (so a swipe that starts on a button does
// not press it). Watches that never report finger-lift act on the press after
// a very short wait (TAP_FALLBACK_MS), and any MOVE beyond a few pixels cancels
// that wait. The catch screen fires on touch-down for timing.
// On the guide, MOVE events drag the document and swipes scroll a chunk.
let down = null
let liftSeen = false // true once this watch has reported a finger lift
let lastMoveAt = 0

function onDown(e) {
  try {
    if (!e || typeof e.x !== 'number') return
    lastMoveAt = 0
    if (screen.instant) return fireTap(e.x, e.y)
    const t = now()
    down = {
      x: e.x, y: e.y, t,
      lastY: e.y, lastT: t, vy: 0,
      scr: screen, dragged: false,
      scroll0: screen.guide ? screen.guide.scroll : 0
    }
  } catch (err) {
    showError('tap', err)
  }
}
function onMove(e) {
  try {
    if (!down || down.scr !== screen || !e) return
    const px = typeof e.x === 'number' ? e.x : e.pos_x
    const py = typeof e.y === 'number' ? e.y : e.pos_y
    if (typeof py !== 'number') return
    const dx = typeof px === 'number' ? Math.abs(px - down.x) : 0
    if (screen.name !== 'guide') {
      // a real drag is a swipe, not a tap: cancel the press-to-act fallback
      if (Math.abs(py - down.y) > 10 || dx > 10) down.dragged = true
      return
    }
    const t = now()
    if (t - lastMoveAt < 40) return
    lastMoveAt = t
    const dy = down.y - py
    if (!down.dragged && (Math.abs(dy) < 8 || Math.abs(dy) < dx)) return
    const dt = Math.max(1, t - down.lastT)
    down.vy = (down.lastY - py) / dt
    down.lastY = py
    down.lastT = t
    down.dragged = true
    lastDrag = t
    scrollAnim = null
    const g = screen.guide
    const want = down.scroll0 + dy
    if (guideLineStart(g, want) !== g.lastStart) setGuideScroll(want)
    else {
      g.scroll = clamp(Math.round(want), 0, g.max)
      updateGuideThumb(g)
    }
  } catch (err) {
    showError('drag', err)
  }
}
function onUp(e) {
  try {
    liftSeen = true
    const d = down
    down = null
    if (!d || d.scr !== screen) return
    if (d.dragged) {
      if (now() - d.lastT < 120 && Math.abs(d.vy) > 0.15) animateGuideScroll(d.vy * 180)
      return
    }
    if (e && typeof e.x === 'number' && (Math.abs(e.x - d.x) > 40 || Math.abs(e.y - d.y) > 40)) return
    fireTap(d.x, d.y)
  } catch (err) {
    showError('tap', err)
  }
}
function fireTap(x, y) {
  // the short den REST nap ignores taps until it finishes
  if (screen.name === 'den' && screen.ui.resting) return
  // the battle stats overlay: any tap closes it
  if (screen.name === 'battle' && screen.ui.stats && screen.ui.stats.open) {
    closeStats()
    return
  }
  // move details overlay (detail screen): any tap closes it
  if (screen.ui.moveInfo && screen.ui.moveInfo.open) {
    closeMoveInfo()
    return
  }
  // shop overlays: the confirm panel and the Wristling picker have their own taps
  if (screen.name === 'shop' && screen.ui.picker && screen.ui.picker.open) {
    wristPickTap(x, y)
    return
  }
  if (screen.name === 'shop' && screen.ui.confirm && screen.ui.confirm.open) {
    shopConfirmTap(x, y)
    return
  }
  // book filter overlay: its own rows/buttons, tap outside closes
  if (screen.name === 'book' && screen.ui.filterMenu && screen.ui.filterMenu.open) {
    bookFilterTap(x, y)
    return
  }
  // the swap menu: a row picks that Wristling, anywhere else cancels
  if (screen.name === 'battle' && screen.ui.swapMenu && screen.ui.swapMenu.open) {
    const o = screen.ui.swapMenu
    for (let i = 0; i < o.choices.length; i++) {
      const ry = o.rows[i].y
      if (x >= 32 && x < 366 && y >= ry && y < ry + 72) {
        const pick = o.choices[i]
        closeSwap()
        act('swap', pick)
        return
      }
    }
    closeSwap()
    return
  }
  // during battle messages a tap skips the wait
  if (screen.name === 'battle' && B.busy) {
    B.until = 0
    return
  }
  const taps = screen.taps
  for (let i = taps.length - 1; i >= 0; i--) {
    const b = taps[i]
    if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) {
      b.fn()
      return
    }
  }
}

function onSwipe(ev) {
  down = null
  if (now() - lastDrag < 250) return true
  const n = screen.name
  if (n === 'guide') {
    if (ev === GESTURE_RIGHT) gotoBack('settings', { page: 0 })
    else if (ev === GESTURE_UP || ev === GESTURE_LEFT) animateGuideScroll(220)
    else if (ev === GESTURE_DOWN) animateGuideScroll(-220)
    else return false
    return true
  }
  if (n === 'den') {
    if (screen.ui.resting) return true
    if (ev === GESTURE_LEFT) { goto('shop', { tab: 'bag' }, 1); return true }
    if (ev === GESTURE_RIGHT) { goto('boss', undefined, -1); return true }
    if (ev === GESTURE_UP) { goto('settings', undefined, 1, 'y'); return true }
    return false
  }
  if (n === 'shop') {
    if (screen.ui.picker && screen.ui.picker.open) return true
    if (screen.ui.confirm && screen.ui.confirm.open) {
      if (ev === GESTURE_RIGHT) closeShopConfirm()
      return true
    }
    if (ev === GESTURE_LEFT && screen.pages > 1) {
      goto('shop', { tab: screen.tab, page: (screen.page + 1) % screen.pages }, 1)
      return true
    }
    if (ev === GESTURE_RIGHT) {
      if (screen.page > 0) goto('shop', { tab: screen.tab, page: screen.page - 1 }, -1)
      else gotoBack('den')
      return true
    }
    return false
  }
  if (n === 'settings') {
    if (ev === GESTURE_LEFT) { goto('settings', { page: (screen.page + 1) % 2 }, 1); return true }
    if (ev === GESTURE_RIGHT) {
      if (screen.page > 0) goto('settings', { page: screen.page - 1 }, -1)
      else home()
      return true
    }
    if (ev === GESTURE_DOWN) { home(); return true }
    return false
  }
  if (n === 'goals') {
    // tabs only change by tap; on the BADGES tab, swipe left/right to turn the badge pages
    if (screen.page === 2) {
      const pages = Math.max(1, Math.ceil(BADGE_TRACKS.length / BADGES_PER_PAGE))
      if (ev === GESTURE_LEFT) {
        badgePage = (badgePage + 1) % pages
        updateBadgePage()
        return true
      }
      if (ev === GESTURE_RIGHT) {
        badgePage = (badgePage + pages - 1) % pages
        updateBadgePage()
        return true
      }
      return false
    }
    // on DAILY / WEEKLY, right still backs out to the den (left does nothing)
    if (ev === GESTURE_RIGHT) { gotoBack('den'); return true }
    return false
  }
  if (n === 'boss' && (ev === GESTURE_LEFT || ev === GESTURE_RIGHT)) { home(); return true }
  if (n === 'book' && screen.ui.filterMenu && screen.ui.filterMenu.open) {
    if (ev === GESTURE_RIGHT) closeBookFilter()
    return true
  }
  if (n === 'book' && screen.infoLayer) {
    if (ev === GESTURE_RIGHT) closeBookInfo()
    return ev === GESTURE_RIGHT || ev === GESTURE_LEFT
  }
  // Swipe left/right to flip pages in the BOOK (including the team picker);
  // swipe right on page 1 goes home, or back to TEAM from the picker
  if (n === 'book') {
    const pick = screen.bookPick
    if (ev === GESTURE_LEFT && screen.pages > 1) {
      goto('book', bookArgFor(pick, (screen.page + 1) % screen.pages), 1)
      return true
    }
    if (ev === GESTURE_RIGHT) {
      if (screen.page > 0) goto('book', bookArgFor(pick, screen.page - 1), -1)
      else if (pick !== null && pick !== undefined) leaveTeamPicker()
      else home()
      return true
    }
    return false
  }
  // Swipe left/right to flip pages in the ALL list; swipe right backs out of TEAM
  if (n === 'team') {
    if (screen.teamAll) {
      if (ev === GESTURE_LEFT && screen.pages > 1) {
        goto('team', { all: true, page: (screen.page + 1) % screen.pages }, 1)
        return true
      }
      if (ev === GESTURE_RIGHT) {
        if (screen.page > 0) goto('team', { all: true, page: screen.page - 1 }, -1)
        else gotoBack('team', undefined)
        return true
      }
      return false
    }
    if (ev === GESTURE_RIGHT) { leaveTeam(); return true }
    return false
  }
  // FEED has two pages: BERRIES (0) and TREATS (1); right on BERRIES goes back
  if (n === 'feed') {
    const a = screen.arg || {}
    const fp = screen.ui.fp ? 1 : 0
    const toPage = (p, dir) => goto('feed', { id: a.id, back: a.back, from: a.from, page: a.page, fp: p }, dir)
    const back = () => {
      if (a.back === 'detail') gotoBack('detail', { id: a.id, from: a.from, page: a.page })
      else home()
    }
    if (ev === GESTURE_LEFT) {
      if (fp === 0) { toPage(1, 1); return true }
      return false
    }
    if (ev === GESTURE_RIGHT) {
      if (fp === 1) toPage(0, -1)
      else back()
      return true
    }
    return false
  }
  if (ev !== GESTURE_RIGHT) return false
  if (n === 'detail') { gotoBack('team', detailBackArg(screen.arg)); return true }
  return n === 'battle' || n === 'catch' || n === 'evolve'
}

// ---------- main loop ----------
function tick() {
  try {
    const t = now()
    tickScroll(t)
    // Watches without finger-lift events: act on the press quickly, not 350 ms later.
    if (down && !liftSeen && !down.dragged && t - down.t > TAP_FALLBACK_MS) {
      const d = down
      down = null
      if (d.scr === screen) fireTap(d.x, d.y)
    }
    if (screen.toastUntil && t > screen.toastUntil) {
      screen.toastUntil = 0
      setVisible(screen.ui.toastBg, false)
      setVisible(screen.ui.toast, false)
    }
    const n = screen.name
    if (n === 'den' && !screen.ui.resting && pendingToasts.length) {
      toast(pendingToasts.join('\n'), GOLD)
      pendingToasts = []
    }
    if (n === 'battle') tickBattle(t)
    else if (n === 'catch') tickCatch(t)
    else if (n === 'evolve') tickEvolve(t)
    else if (n === 'settings') tickSettings(t)
    else if (n === 'detail') tickDetail(t)
    // once a minute: hunger, healing, free tracks
    if (t - lastMinute >= 60000) {
      passTime(t - lastMinute, n === 'battle' || n === 'catch') // no healing mid-fight
      lastMinute = t
    }
    if (n === 'den') {
      tickRest(t)
      denIdle(t)
      // elapsed-time check: a modulo can skip or double-fire when the timer drifts
      if (t - lastFacing >= 400) {
        lastFacing = t
        updateFacing()
      }
    }
    if (n === 'den' && t - lastSensor >= 5000) {
      lastSensor = t
      updateSteps()
      if (t - lastHeart >= 60000) {
        lastHeart = t
        updateHeart()
      }
      updateDen()
    }
    if ((saveAt && t >= saveAt) || t - lastSave >= SAVE_EVERY_MS) flushSave()
  } catch (e) {
    if (timer !== null) clearInterval(timer)
    timer = null
    showError('tick', e)
  }
}

function showError(where, e) {
  const stack = e && e.stack ? String(e.stack).split('\n').slice(0, 4).join('\n') : ''
  const msg = where + ' / ' + step + ': ' + (e && e.message ? e.message : String(e)) + '\n' + stack
  console.log('WRISTLINGS ERROR ' + msg)
  createWidget(widget.TEXT, { x: 15, y: 40, w: (W || 390) - 30, h: 380, text: msg, text_size: 18, color: RED, text_style: text_style.WRAP })
}

Page({
  build() {
    try {
      step = 'device'
      const info = getDeviceInfo()
      W = info.width
      H = info.height
      CX = Math.round(W / 2)
      try {
        setStatusBarVisible(false)
      } catch (e) {
        // keep the status bar
      }
      // Zepp OS expands the page if any widget sits below the screen while Settings
      // slides in from y=450, so an up-swipe scrolls into black and gets stuck.
      try {
        setScrollLock({ lock: true })
      } catch (e) {
        // older runtime
      }
      step = 'load'
      // forget any screen left over from an earlier run of this page
      screen = { name: '', ws: [], poss: [], taps: [], ui: {}, root: null }
      scrollAnim = null
      saveAt = 0
      lastDrag = 0
      notices.length = 0
      weatherCache = { t: 0, kind: null }
      storage = new LocalStorage()
      st = null
      st = load()
      const t = now()
      if (st.last) passTime(t - st.last)
      lastSave = t
      lastMinute = t
      lastSensor = t
      if (st.started) {
        updateSteps()
        checkSleep()
      }
      step = 'screen'
      if (!st.started) goto('starter')
      else home()
      try {
        onGesture({ callback: onSwipe })
      } catch (e) {
        console.log('WRISTLINGS no swipe events: ' + e)
      }
      timer = setInterval(tick, TICK_MS)
    } catch (e) {
      showError('build', e)
    }
  },
  onDestroy() {
    if (timer !== null) clearInterval(timer)
    compassOff()
    try {
      offGesture()
    } catch (e) {
      // nothing to undo
    }
    if (st) flushSave()
  }
})
