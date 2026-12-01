// Depth Crawl — raycaster, sprite renderer, shading cache, and automap

import {
  FOV_PLANE, MAX_DEPTH, MW, MH, MAP_CELL, FOG_LEVELS,
  WHITE, GOLD, CYAN, GREEN, PURPLE, WOOD, WOOD_SEAM, IRON, IRON_BAR,
  SPRITES, SPRITE_SLICES, BAKED_SLICE_PX,
  getBiome, solid, ease, scale, mix
} from './data.js'

const shadeCache = {}
const zbuf = []
let canvasFailures = 0

export function clearShadeCache() {
  for (const k in shadeCache) delete shadeCache[k]
}

export function fogLevel(d, fogC) {
  return Math.round((1 / (1 + fogC * d * d)) * FOG_LEVELS)
}

export function shade(c, level) {
  const key = c * 32 + level
  let v = shadeCache[key]
  if (v === undefined) {
    v = scale(c, level / FOG_LEVELS)
    shadeCache[key] = v
  }
  return v
}

function mapCell(map, x, y) {
  if (x < 0 || y < 0 || x >= MW || y >= MH) return '#'
  return map[y][x]
}

function monK(anim) {
  return anim && anim.mon ? ease(anim.t / anim.dur) : 1
}

export function render(ctx) {
  const { cv, W, VH, HOR, cam, map, seen, fogC, colW, anim, depth, idleHQ } = ctx
  // moving always uses the chosen detail width; IDLE HQ adds a crisp 2 px frame once the view settles
  const stepW = anim ? colW : idleHQ ? Math.min(colW, 2) : colW
  const biome = getBiome(depth)
  let seenChanged = false

  try {
    cv.clear({ x: 0, y: 0, w: W, h: VH })
    const dirX = Math.cos(cam.a)
    const dirY = Math.sin(cam.a)
    const plX = -dirY * FOV_PLANE
    const plY = dirX * FOV_PLANE
    const cols = Math.ceil(W / stepW)
    const px = cam.x
    const py = cam.y

    let runX = 0
    let runTop = -1
    let runBot = -1
    let runColor = -1
    const flush = (endX) => {
      if (runColor >= 0 && runBot > runTop) {
        cv.drawRect({ x1: runX, y1: runTop, x2: endX - 1, y2: runBot, color: runColor })
      }
    }

    for (let c = 0; c < cols; c++) {
      const sx = c * stepW
      const camX = (2 * (sx + stepW / 2)) / W - 1
      const rdx = dirX + plX * camX
      const rdy = dirY + plY * camX
      let mx = Math.floor(px)
      let my = Math.floor(py)
      const ddx = rdx === 0 ? 1e9 : Math.abs(1 / rdx)
      const ddy = rdy === 0 ? 1e9 : Math.abs(1 / rdy)
      const stepX = rdx < 0 ? -1 : 1
      const stepY = rdy < 0 ? -1 : 1
      let sdx = rdx < 0 ? (px - mx) * ddx : (mx + 1 - px) * ddx
      let sdy = rdy < 0 ? (py - my) * ddy : (my + 1 - py) * ddy
      let side = 0
      let hit = '#'
      let n = 0
      for (; n < MAX_DEPTH; n++) {
        if (sdx < sdy) {
          sdx += ddx
          mx += stepX
          side = 0
        } else {
          sdy += ddy
          my += stepY
          side = 1
        }
        const ch = mapCell(map, mx, my)
        const dcur = side === 0 ? sdx - ddx : sdy - ddy
        const lit = fogLevel(dcur, fogC) > 0
        if (lit && mx >= 0 && my >= 0 && mx < MW && my < MH && !seen[my][mx]) {
          seen[my][mx] = true
          seenChanged = true
        }
        if (solid(ch)) {
          hit = ch
          break
        }
        if (!lit) {
          n = MAX_DEPTH
          break
        }
      }
      let dist = side === 0 ? sdx - ddx : sdy - ddy
      if (n >= MAX_DEPTH) dist = 1e9
      if (dist < 0.05) dist = 0.05
      zbuf[c] = dist

      let top = 0
      let bot = 0
      let color = -1
      const level = fogLevel(dist, fogC)
      if (level > 0) {
        const h = VH / dist
        top = Math.max(0, Math.round(HOR - h / 2))
        bot = Math.min(VH, Math.round(HOR + h / 2))
        let wx = side === 0 ? py + dist * rdy : px + dist * rdx
        wx -= Math.floor(wx)
        let base
        if (hit === 'D') {
          const plank = (wx * 4) % 1
          base = wx < 0.06 || wx > 0.94 || plank < 0.08 ? WOOD_SEAM[side] : WOOD[side]
          if (wx > 0.7 && wx < 0.8) base = side ? 0xb08a20 : 0xd4a82a
        } else if (hit === 'G') {
          base = (wx * 6) % 1 < 0.4 ? IRON_BAR[side] : IRON[side]
        } else if (hit === 'C') {
          base = Math.abs(wx - 0.32) < 0.03 || Math.abs(wx - 0.64) < 0.025 || wx < 0.05 || wx > 0.95 ? biome.seam[side] : biome.crack[side]
        } else {
          base = wx < 0.05 || wx > 0.95 || Math.abs(wx - 0.5) < 0.025 ? biome.seam[side] : biome.stone[side]
        }
        color = shade(base, level)
      }
      if (color !== runColor || top !== runTop || bot !== runBot) {
        flush(sx)
        runX = sx
        runTop = top
        runBot = bot
        runColor = color
      }
    }
    flush(Math.min(W, cols * stepW))

    drawSprites(ctx, dirX, dirY, plX, plY, cols, stepW)
    canvasFailures = 0
  } catch (e) {
    canvasFailures++
    if (canvasFailures === 1 || canvasFailures % 50 === 0) console.log('DEPTH CRAWL canvas error: ' + e)
  }

  return seenChanged
}

export function drawSprites(ctx, dirX, dirY, plX, plY, cols, stepW) {
  const { cv, W, VH, HOR, cam, items, mons, fogC, anim } = ctx
  const plane2 = plX * plX + plY * plY
  const list = []
  const k = monK(anim)
  const add = (obj, x, y, def) => {
    const rx = x - cam.x
    const ry = y - cam.y
    const depth = rx * dirX + ry * dirY
    if (depth < 0.25) return
    const camX = (rx * plX + ry * plY) / (depth * plane2)
    if (camX < -2 || camX > 2) return
    list.push({ obj, def, depth, sx: ((camX + 1) / 2) * W })
  }
  for (let i = 0; i < items.length; i++) add(items[i], items[i].x + 0.5, items[i].y + 0.5, SPRITES[items[i].k])
  for (let i = 0; i < mons.length; i++) {
    const m = mons[i]
    add(m, m.fx + (m.x - m.fx) * k + 0.5, m.fy + (m.y - m.fy) * k + 0.5, SPRITES[m.t])
  }
  list.sort((a, b) => b.depth - a.depth)

  for (let i = 0; i < list.length; i++) {
    const it = list[i]
    const def = it.def
    const unit = VH / it.depth
    const size = unit * def.size
    const floorY = HOR + unit / 2
    const top = floorY - size - unit * def.lift
    const left = it.sx - size / 2
    const level = Math.max(fogLevel(it.depth, fogC), Math.round(def.glow * FOG_LEVELS * (fogC > 1 ? 0.5 : 1)))
    if (level <= 0) continue
    const o = it.obj
    const flash = o.flash > 0
    const wind = o.wind > 0
    const c0 = Math.max(0, Math.floor(left / stepW))
    const c1 = Math.min(cols - 1, Math.floor((left + size) / stepW))
    const baked = def.baked && size <= SPRITE_SLICES * BAKED_SLICE_PX ? def.baked : null
    let open = {}
    for (let c = c0; c <= c1 + 1; c++) {
      const cur = {}
      if (c <= c1 && it.depth < zbuf[c]) {
        const u = (c * stepW + stepW / 2 - left) / size
        if (u >= 0 && u < 1) {
          const parts = baked
            ? baked[Math.max(0, Math.min(SPRITE_SLICES - 1, Math.round(u * SPRITE_SLICES - 0.5)))]
            : def.shape(u, o, ctx)
          for (let p = 0; p < parts.length; p++) {
            const y1 = Math.max(0, Math.round(top + parts[p][0] * size))
            const y2 = Math.min(VH, Math.round(top + parts[p][1] * size))
            if (y2 <= y1) continue
            let col = parts[p][2]
            if (flash) col = WHITE
            else if (wind) col = mix(col, 0xff2020, 0.35)
            col = shade(col, flash ? FOG_LEVELS : level)
            cur[y1 + ':' + y2 + ':' + col] = { y1, y2, col }
          }
        }
      }
      for (const key in open) {
        if (!cur[key]) {
          const r = open[key]
          cv.drawRect({ x1: r.x0, y1: r.y1, x2: c * stepW - 1, y2: r.y2, color: r.col })
          delete open[key]
        }
      }
      for (const key in cur) if (!open[key]) open[key] = { x0: c * stepW, y1: cur[key].y1, y2: cur[key].y2, col: cur[key].col }
    }
  }
}

function cellColor(map, items, x, y) {
  const c = map[y][x]
  if (c === '#' || c === 'C') return 0x5a5146
  if (c === 'D') return 0x8c5a2e
  if (c === 'G') return 0x7a808a
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (it.x === x && it.y === y) {
      if (it.k === 'key') return GOLD
      if (it.k === 'exit') return CYAN
      if (it.k === 'chest') return 0xb08a40
      if (it.k === 'shrine') return PURPLE
      if (it.k === 'merchant') return GREEN
      if (it.k === 'lever') return 0x9a7ad0
      if (it.k === 'spikes') return 0x6a6e76
    }
  }
  return 0x2a251f
}

export function drawAutomap(mapCv, map, seen, items) {
  try {
    mapCv.clear({ x: 0, y: 0, w: MW * MAP_CELL, h: MH * MAP_CELL })
    for (let y = 0; y < MH; y++) {
      let x0 = -1
      let col = -1
      for (let x = 0; x <= MW; x++) {
        const c = x < MW && seen[y][x] ? cellColor(map, items, x, y) : -1
        if (c !== col) {
          if (col >= 0) {
            mapCv.drawRect({ x1: x0 * MAP_CELL, y1: y * MAP_CELL, x2: x * MAP_CELL - 1, y2: y * MAP_CELL + MAP_CELL - 1, color: col })
          }
          x0 = x
          col = c
        }
      }
    }
  } catch (e) {
    console.log('DEPTH CRAWL automap error: ' + e)
  }
}