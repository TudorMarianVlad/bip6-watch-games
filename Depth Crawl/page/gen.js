// Depth Crawl — procedural floor generation and monster factory

import { MW, MH, DX, DY, MONS, solid, mulberry32 } from './data.js'

export function makeMon(t, x, y, depth) {
  const d = MONS[t]
  const hp = Math.round(d.hp * (1 + 0.2 * (depth - 1)))
  return { t, x, y, fx: x, fy: y, hp, max: hp, awake: false, wind: 0, tick: 0, flash: 0 }
}

export function genFloor(depth, seed) {
  const R = mulberry32(seed)
  const ri = (a, b) => a + Math.floor(R() * (b - a + 1))
  const pick = (arr) => arr[Math.floor(R() * arr.length)]
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(R() * (i + 1))
      const t = arr[i]
      arr[i] = arr[j]
      arr[j] = t
    }
    return arr
  }

  const g = []
  for (let y = 0; y < MH; y++) g.push(new Array(MW).fill('#'))

  // rooms
  const rooms = []
  for (let tries = 0; tries < 300 && rooms.length < 8; tries++) {
    const w = pick([3, 3, 5, 5, 7])
    const h = pick([3, 3, 5, 5])
    const x = 1 + 2 * ri(0, Math.floor((MW - 2 - w) / 2))
    const y = 1 + 2 * ri(0, Math.floor((MH - 2 - h) / 2))
    let ok = true
    for (const r of rooms) {
      if (x - 1 < r.x + r.w && x + w + 1 > r.x && y - 1 < r.y + r.h && y + h + 1 > r.y) {
        ok = false
        break
      }
    }
    if (!ok) continue
    rooms.push({ x, y, w, h, cx: x + Math.floor(w / 2), cy: y + Math.floor(h / 2) })
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) g[yy][xx] = '.'
  }

  // corridors: each room to its nearest earlier room, plus a couple of loops
  const carveL = (a, b) => {
    const hFirst = R() < 0.5
    let x = a.cx
    let y = a.cy
    const goX = () => {
      while (x !== b.cx) {
        x += x < b.cx ? 1 : -1
        g[y][x] = '.'
      }
    }
    const goY = () => {
      while (y !== b.cy) {
        y += y < b.cy ? 1 : -1
        g[y][x] = '.'
      }
    }
    if (hFirst) {
      goX()
      goY()
    } else {
      goY()
      goX()
    }
  }
  for (let i = 1; i < rooms.length; i++) {
    let best = 0
    let bd = 1e9
    for (let j = 0; j < i; j++) {
      const d = Math.abs(rooms[i].cx - rooms[j].cx) + Math.abs(rooms[i].cy - rooms[j].cy)
      if (d < bd) {
        bd = d
        best = j
      }
    }
    carveL(rooms[i], rooms[best])
  }
  for (let i = 0; i < 2 && rooms.length > 3; i++) carveL(pick(rooms), pick(rooms))

  const start = rooms[0]
  const sx = start.cx
  const sy = start.cy
  const its = []
  const ms = []
  const taken = {}
  const key = (x, y) => x + ',' + y
  taken[key(sx, sy)] = true

  const bfs = () => {
    const d = []
    for (let y = 0; y < MH; y++) d.push(new Array(MW).fill(-1))
    d[sy][sx] = 0
    const q = [sx, sy]
    for (let i = 0; i < q.length; i += 2) {
      const x = q[i]
      const y = q[i + 1]
      for (let k = 0; k < 4; k++) {
        const nx = x + DX[k]
        const ny = y + DY[k]
        if (nx < 0 || ny < 0 || nx >= MW || ny >= MH) continue
        if (d[ny][nx] >= 0 || solid(g[ny][nx])) continue
        d[ny][nx] = d[y][x] + 1
        q.push(nx, ny)
      }
    }
    return d
  }
  let dist = bfs()
  const floorCells = () => {
    const out = []
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (dist[y][x] > 0) out.push([x, y, dist[y][x]])
    return out
  }

  // an enclosed one-tile nook behind a wall: F floor, W wall to convert, B the nook
  const nook = (fx, fy, d) => {
    const wx = fx + DX[d]
    const wy = fy + DY[d]
    const bx = fx + 2 * DX[d]
    const by = fy + 2 * DY[d]
    if (bx < 1 || by < 1 || bx > MW - 2 || by > MH - 2) return null
    if (g[wy][wx] !== '#' || g[by][bx] !== '#') return null
    for (let k = 0; k < 4; k++) {
      const nx = bx + DX[k]
      const ny = by + DY[k]
      if (nx === wx && ny === wy) continue
      if (g[ny][nx] !== '#') return null
    }
    return { wx, wy, bx, by }
  }
  const findNook = (cells) => {
    for (const c of cells) {
      const dirs = shuffle([0, 1, 2, 3])
      for (const d of dirs) {
        const n = nook(c[0], c[1], d)
        if (!n || taken[key(n.bx, n.by)]) continue
        let clash = false
        for (let k = 0; k < 4; k++) {
          const nx = n.wx + DX[k]
          const ny = n.wy + DY[k]
          if ((nx === c[0] && ny === c[1]) || (nx === n.bx && ny === n.by)) continue
          if (taken[key(nx, ny)] || g[ny][nx] !== '#') clash = true
        }
        if (!clash) return n
      }
    }
    return null
  }

  // exit: a nook behind the locked door, as far from the start as possible
  let cells = floorCells().sort((a, b) => b[2] - a[2])
  const maxD = cells.length ? cells[0][2] : 1
  const far = shuffle(cells.slice(0, Math.max(8, Math.floor(cells.length / 4))))
  let ex = findNook(far) || findNook(cells)
  let doorX = -1
  let doorY = -1
  if (ex) {
    g[ex.wy][ex.wx] = 'D'
    g[ex.by][ex.bx] = '.'
    doorX = ex.wx
    doorY = ex.wy
    its.push({ k: 'exit', x: ex.bx, y: ex.by })
    taken[key(ex.bx, ex.by)] = true
    taken[key(ex.wx, ex.wy)] = true
  } else {
    const c = cells[0]
    its.push({ k: 'exit', x: c[0], y: c[1] })
    taken[key(c[0], c[1])] = true
  }
  dist = bfs()
  cells = floorCells()
  const free = (c) => !taken[key(c[0], c[1])]

  // key: far from the start and not right next to the door
  let keyX = -1
  let keyY = -1
  if (ex) {
    let kc = shuffle(cells.filter((c) => free(c) && c[2] >= maxD * 0.4 && Math.abs(c[0] - doorX) + Math.abs(c[1] - doorY) >= 5))
    if (!kc.length) kc = cells.filter(free).sort((a, b) => b[2] - a[2])
    const c = kc[0]
    keyX = c[0]
    keyY = c[1]
    its.push({ k: 'key', x: keyX, y: keyY })
    taken[key(keyX, keyY)] = true
  }

  // secret nook behind a cracked wall, with a chest
  if (R() < 0.7) {
    const n = findNook(shuffle(cells.slice()))
    if (n) {
      g[n.wy][n.wx] = 'C'
      g[n.by][n.bx] = '.'
      its.push({ k: 'chest', x: n.bx, y: n.by })
      taken[key(n.bx, n.by)] = true
      taken[key(n.wx, n.wy)] = true
    }
  }

  // vault behind an iron gate, opened by a lever in the middle of another room
  if (depth >= 2 && R() < 0.6) {
    const n = findNook(shuffle(cells.slice()))
    const leverRooms = shuffle(rooms.slice(1).filter((r) => !taken[key(r.cx, r.cy)] && dist[r.cy][r.cx] > 0))
    if (n && leverRooms.length) {
      g[n.wy][n.wx] = 'G'
      g[n.by][n.bx] = '.'
      its.push({ k: 'chest', x: n.bx, y: n.by })
      const r = leverRooms[0]
      its.push({ k: 'lever', x: r.cx, y: r.cy, on: false })
      taken[key(n.bx, n.by)] = true
      taken[key(n.wx, n.wy)] = true
      taken[key(r.cx, r.cy)] = true
    }
  }

  const placeInRoom = (k, extra) => {
    const openRooms = shuffle(rooms.slice(1).filter((r) => !taken[key(r.cx, r.cy)] && dist[r.cy][r.cx] > 0))
    if (!openRooms.length) return null
    const r = openRooms[0]
    const it = Object.assign({ k, x: r.cx, y: r.cy }, extra || {})
    its.push(it)
    taken[key(r.cx, r.cy)] = true
    return it
  }

  const placeRandom = (k, extra, minDist) => {
    const c = shuffle(cells.filter((c) => free(c) && c[2] >= (minDist || 1)))[0]
    if (!c) return null
    const it = Object.assign({ k, x: c[0], y: c[1] }, extra || {})
    its.push(it)
    taken[key(c[0], c[1])] = true
    return it
  }

  // shrine: risk-reward altar in a room
  if (R() < 0.55) {
    placeInRoom('shrine', { kind: pick(['blood', 'flame', 'fortune']) })
  }

  // wandering merchant: guaranteed on floors 2, 5, 8... or 30% chance on other floors >= 2
  if (depth >= 2 && (depth % 3 === 2 || R() < 0.3)) {
    placeInRoom('merchant', { pot: true, oil: true, upg: true })
  }

  // open-room chest (floor 2+): 50% chance it's a Mimic!
  if (depth >= 2 && R() < 0.45) {
    placeInRoom('chest', { mimic: R() < 0.5 })
  }

  // spikes in corridors
  if (depth >= 2) {
    const corridor = cells.filter((c) => {
      if (!free(c) || c[2] < 3) return false
      const ew = !solid(g[c[1]][c[0] - 1]) && !solid(g[c[1]][c[0] + 1]) && solid(g[c[1] - 1][c[0]]) && solid(g[c[1] + 1][c[0]])
      const ns = !solid(g[c[1] - 1][c[0]]) && !solid(g[c[1] + 1][c[0]]) && solid(g[c[1]][c[0] - 1]) && solid(g[c[1]][c[0] + 1])
      return ew || ns
    })
    shuffle(corridor)
    const n = Math.min(corridor.length, Math.min(5, 1 + Math.floor(depth / 2)))
    for (let i = 0; i < n; i++) {
      its.push({ k: 'spikes', x: corridor[i][0], y: corridor[i][1] })
      taken[key(corridor[i][0], corridor[i][1])] = true
    }
  }

  // loot
  const piles = ri(3, 5)
  for (let i = 0; i < piles; i++) placeRandom('gold', { n: 2 + depth * 2 + ri(0, 4) })
  if (R() < 0.6) placeRandom('potion')
  if (depth >= 4 && R() < 0.4) placeRandom('potion')
  placeRandom('oil')
  if (R() < 0.4) placeRandom('oil')

  // milestone boss every 5th floor (guards the key, or the farthest tile from start)
  let hasBoss = false
  if (depth % 5 === 0) {
    const bossCandidates = cells.filter((c) => free(c) && c[2] >= 5)
    if (bossCandidates.length) {
      if (keyX >= 0) {
        bossCandidates.sort((a, b) => (Math.abs(a[0] - keyX) + Math.abs(a[1] - keyY)) - (Math.abs(b[0] - keyX) + Math.abs(b[1] - keyY)))
      } else {
        bossCandidates.sort((a, b) => b[2] - a[2])
      }
      const bc = bossCandidates[0]
      ms.push(makeMon('warden', bc[0], bc[1], depth))
      taken[key(bc[0], bc[1])] = true
      hasBoss = true
    }
  }

  // monsters
  const pool =
    depth === 1
      ? ['rat', 'rat', 'rat', 'slime', 'slime']
      : depth === 2
      ? ['rat', 'rat', 'slime', 'wisp', 'skeleton', 'skeleton']
      : depth < 5
      ? ['rat', 'slime', 'wisp', 'wisp', 'skeleton', 'skeleton', 'brute']
      : ['slime', 'wisp', 'wisp', 'skeleton', 'skeleton', 'brute', 'brute']
  const count = Math.min(12, 3 + Math.floor(depth * 1.3))
  for (let i = 0; i < count; i++) {
    const t = pick(pool)
    const c = shuffle(cells.filter((c) => free(c) && c[2] >= 5))[0]
    if (!c) break
    ms.push(makeMon(t, c[0], c[1], depth))
    taken[key(c[0], c[1])] = true
    if (t === 'rat') {
      for (let k = 0; k < 4; k++) {
        const nx = c[0] + DX[k]
        const ny = c[1] + DY[k]
        if (!solid(g[ny][nx]) && !taken[key(nx, ny)] && dist[ny][nx] > 0) {
          ms.push(makeMon('rat', nx, ny, depth))
          taken[key(nx, ny)] = true
          break
        }
      }
    }
  }

  // start facing an open direction
  let face = 0
  for (let k = 0; k < 4; k++) {
    if (!solid(g[sy + DY[k]][sx + DX[k]])) {
      face = k
      break
    }
  }
  return { g, items: its, mons: ms, sx, sy, face, hasBoss }
}