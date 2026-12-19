'use client'

/**
 * The Tournament hall, in 3D and built for a phone held upright: one room per
 * study day in a straight run, the field standing in the rooms ahead, and the
 * student's own figure walking forward as tasks are cleared. Every position
 * comes from the student's records: the figure's place from the tasks cleared,
 * the dimmed part of the field from the Climb rank. The field is a picture of
 * the Climb (one marker stands for many places) — not real candidates.
 */
import { useEffect, useRef, useState } from 'react'
import type { BoardLevel } from './RankBoard'

const pad = (n: number) => String(n).padStart(2, '0')
const fmt = (n: number) => n.toLocaleString('en-IN')
const GAP = 6, HALF = 3.3, TOP = 5.2
const KEY = 'cm:day0:hallZ'
const CARD = 'rounded-xl border border-white/[0.08] bg-[#131822]'
const CHIP = 'rounded-md border border-white/[0.10] bg-[#0B0E14]/80 px-2 py-1 font-mono text-[10.5px] uppercase tracking-[0.1em] tabular-nums backdrop-blur-sm'

/** Where a task's checkpoint stands inside the day's room, and where the figure waits. */
const hoopZ = (i: number, n: number) => -(1.3 + (i / n) * (GAP - 1.7))
const standZ = (cleared: number, n: number) => (cleared >= n ? -GAP + 0.7 : hoopZ(cleared, n) + 1.5)

function leftText(ms: number) {
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60)
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m % 60}m` : `${Math.max(1, m)}m`
}

export function Arena({ levels, applicants, days, rank, trialDays, closesAt, dayLabel = 'Day 1', room = 1, storeKey = KEY, onOpen }: {
  levels: BoardLevel[]; applicants: number; days: number; rank: number
  trialDays: number; closesAt: string | null; dayLabel?: string
  room?: number                      // the room the student is in (1 = the first day)
  storeKey?: string                  // where the figure's last seen place is remembered
  onOpen?: (key: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const n = Math.max(1, levels.length)
  const cleared = levels.filter((l) => l.state === 'cleared').length
  const live = useRef({ cleared, rank, n })
  const [ok, setOk] = useState(true)
  const [now, setNow] = useState<number | null>(null)

  useEffect(() => { live.current = { cleared, rank, n } }, [cleared, rank, n])
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick, 0), id = setInterval(tick, 30000)
    return () => { clearTimeout(first); clearInterval(id) }
  }, [])

  useEffect(() => {
    let dead = false, raf = 0
    let cleanup = () => {}
    ;(async () => {
      const THREE = await import('three')
      const cv = canvas.current, holder = box.current
      if (dead || !cv || !holder) return
      let renderer: import('three').WebGLRenderer
      try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'low-power' }) } catch { setOk(false); return }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches

      const AMBER = 0xF59E0B, GREEN = 0x10B981, INK = 0x0B0E14
      const scene = new THREE.Scene()
      scene.background = new THREE.Color(INK)
      scene.fog = new THREE.Fog(INK, 9, 92)
      const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 300)
      scene.add(new THREE.HemisphereLight(0xb4c0d8, 0x0b0e14, 1.0))
      const sun = new THREE.DirectionalLight(0xffffff, 0.55); sun.position.set(4, 10, 8); scene.add(sun)

      const LEN = days * GAP
      const lam = (color: number) => new THREE.MeshLambertMaterial({ color })
      const glow = (color: number) => new THREE.MeshBasicMaterial({ color })
      const add = (geo: import('three').BufferGeometry, mat: import('three').Material, x: number, y: number, z: number) => {
        const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); scene.add(m); return m
      }

      // Floor, the lane down the middle, and the side walls
      const floor = add(new THREE.PlaneGeometry(HALF * 2 + 14, LEN + 60), lam(0x10141d), 0, 0, -LEN / 2 + 10); floor.rotation.x = -Math.PI / 2
      const lane = add(new THREE.PlaneGeometry(1.5, LEN + 4), lam(0x171d29), 0, 0.005, -LEN / 2 + 1); lane.rotation.x = -Math.PI / 2
      const wallGeo = new THREE.BoxGeometry(0.22, 2.6, LEN), wallMat = lam(0x161c28)
      add(wallGeo, wallMat, -HALF, 1.3, -LEN / 2); add(wallGeo, wallMat, HALF, 1.3, -LEN / 2)

      // Text drawn onto a small canvas and shown as a board that always faces the camera
      const label = (text: string, color: string, w: number, fog = true) => {
        const c = document.createElement('canvas'); c.width = 512; c.height = 112
        const tex = new THREE.CanvasTexture(c)
        const draw = (t: string) => {
          const g = c.getContext('2d'); if (!g) return
          g.clearRect(0, 0, 512, 112); g.font = '600 50px ui-monospace, Menlo, Consolas, monospace'
          g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 256, 58); tex.needsUpdate = true
        }
        draw(text)
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, fog, depthWrite: false }))
        s.scale.set(w, (w * 112) / 512, 1)
        return { s, draw }
      }

      // One gate per study day
      const post = new THREE.BoxGeometry(0.3, TOP, 0.3), beam = new THREE.BoxGeometry(HALF * 2 + 0.3, 0.3, 0.3), sill = new THREE.BoxGeometry(HALF * 2, 0.03, 0.14)
      const mOpen = glow(AMBER), mShut = lam(0x2A3346), mLast = glow(GREEN)
      for (let d = 1; d <= days; d++) {
        const z = -d * GAP, last = d === days, open = d <= trialDays
        const m = last ? mLast : open ? mOpen : mShut
        add(post, m, -HALF, TOP / 2, z); add(post, m, HALF, TOP / 2, z); add(beam, m, 0, TOP, z); add(sill, m, 0, 0.02, z)
        if (last) { const t = label(`DAY ${pad(d)} · #1`, '#10B981', 9); t.s.position.set(0, TOP + 1.6, z); scene.add(t.s) }
        else if (open) { const t = label(`DAY ${pad(d)}`, '#F59E0B', 4.6); t.s.position.set(0, TOP + 0.8, z); scene.add(t.s) }
        else if (d % 10 === 0) { const t = label(`DAY ${pad(d)}`, '#8B95A7', 4.6); t.s.position.set(0, TOP + 0.8, z); scene.add(t.s) }
      }
      // The barrier where the trial ends
      if (trialDays > 0 && trialDays < days) {
        const z = -trialDays * GAP - 0.2
        add(new THREE.PlaneGeometry(HALF * 2, TOP - 0.3), new THREE.MeshBasicMaterial({ color: 0x525C70, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }), 0, TOP / 2, z)
        const bar = new THREE.BoxGeometry(HALF * 2, 0.1, 0.1), barMat = lam(0x8B95A7)
        for (const y of [1.1, 2.3, 3.5]) add(bar, barMat, 0, y, z)
        const t = label(`DAY ${pad(trialDays + 1)} · LOCKED`, '#F3F5F8', 5.6); t.s.position.set(0, 2.9, z + 0.25); scene.add(t.s)
      }

      // The field: markers spread evenly over the rooms, nearest the entry first
      const N = Math.min(2400, days * 60)
      const bodies = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.15, 0.48, 2, 6), new THREE.MeshLambertMaterial({ color: 0xffffff }), N)
      const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshLambertMaterial({ color: 0xffffff }), N)
      const M = new THREE.Matrix4()
      let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
      for (let i = 0; i < N; i++) {
        const z = -0.8 - ((i + rnd()) / N) * (LEN - 1.2), x = (rnd() < 0.5 ? -1 : 1) * (1.05 + rnd() * (HALF - 1.5))
        M.setPosition(x, 0.4, z); bodies.setMatrixAt(i, M); M.setPosition(x, 0.92, z); heads.setMatrixAt(i, M)
      }
      scene.add(bodies, heads)
      const cAhead = new THREE.Color(0x8B95A7), cPassed = new THREE.Color(0x283040)
      let painted = -1
      const paint = (passed: number) => {
        if (passed === painted) return; painted = passed
        for (let i = 0; i < N; i++) { const c = i < passed ? cPassed : cAhead; bodies.setColorAt(i, c); heads.setColorAt(i, c) }
        if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true
        if (heads.instanceColor) heads.instanceColor.needsUpdate = true
      }

      // Today's tasks: one checkpoint each, standing across the lane
      const count = live.current.n, base = -(room - 1) * GAP
      const hoopGeo = new THREE.TorusGeometry(0.95, 0.045, 8, 40)
      const hoops = Array.from({ length: count }, (_, i) => {
        const mat = new THREE.MeshBasicMaterial({ color: 0x3a4458, transparent: true })
        const mesh = add(hoopGeo, mat, 0, 1.05, base + hoopZ(i, count))
        return { mat, mesh }
      })

      // You
      const you = new THREE.Group()
      const part = (geo: import('three').BufferGeometry, color: number, x: number, y: number, z: number, parent: import('three').Object3D = you) => {
        const m = new THREE.Mesh(geo, lam(color)); m.position.set(x, y, z); parent.add(m); return m
      }
      part(new THREE.CapsuleGeometry(0.2, 0.4, 4, 10), AMBER, 0, 1.08, 0)
      part(new THREE.SphereGeometry(0.155, 16, 12), 0xE6EAF0, 0, 1.6, 0)
      part(new THREE.BoxGeometry(0.27, 0.34, 0.13), 0x1A2130, 0, 1.12, 0.21)
      const limb = (x: number, y: number, r: number, len: number, color: number) => {
        const g = new THREE.Group(); g.position.set(x, y, 0); you.add(g)
        part(new THREE.CapsuleGeometry(r, len, 3, 8), color, 0, -len / 2 - r, 0, g); return g
      }
      const armL = limb(-0.27, 1.36, 0.058, 0.36, AMBER), armR = limb(0.27, 1.36, 0.058, 0.36, AMBER)
      const legL = limb(-0.1, 0.76, 0.078, 0.52, 0x4a556b), legR = limb(0.1, 0.76, 0.078, 0.52, 0x4a556b)
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.58, 40), new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, side: THREE.DoubleSide }))
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; you.add(ring)
      const tag = label('', '#F59E0B', 2.5, false); tag.s.position.y = 2.1; you.add(tag.s)
      const lamp = new THREE.PointLight(AMBER, 9, 9); lamp.position.y = 2.2; you.add(lamp)
      scene.add(you)

      const goal = () => base + standZ(live.current.cleared, live.current.n)
      const seen = Number(sessionStorage.getItem(storeKey))
      let z = still || !Number.isFinite(seen) || seen === 0 ? goal() : Math.min(base, Math.max(base - GAP, seen))
      let shownRank = -1, yaw = 0, yawTo = 0, visible = true
      const t0 = performance.now(); let prev = t0
      const camAt = new THREE.Vector3(), lookAt = new THREE.Vector3()

      const frame = (ts: number) => {
        raf = requestAnimationFrame(frame)
        if (!visible) { prev = ts; return }
        const dt = Math.min(0.05, (ts - prev) / 1000); prev = ts
        const t = (ts - t0) / 1000, to = goal(), L = live.current
        const moving = Math.abs(to - z) > 0.02
        if (moving) z += Math.sign(to - z) * Math.min(Math.abs(to - z), dt * 1.5)
        else if (z !== to) { z = to; sessionStorage.setItem(storeKey, String(z)) }
        you.position.z = z
        const sw = moving ? Math.sin(t * 9) * 0.7 : Math.sin(t * 1.6) * 0.04
        legL.rotation.x = sw; legR.rotation.x = -sw; armL.rotation.x = -sw * 0.8; armR.rotation.x = sw * 0.8
        ring.scale.setScalar(1 + 0.22 * Math.sin(t * 3)); ring.material.opacity = 0.85 - 0.45 * Math.abs(Math.sin(t * 3))
        if (L.rank !== shownRank) { shownRank = L.rank; tag.draw(`YOU · #${fmt(L.rank)}`); paint(Math.round(((applicants - L.rank) / applicants) * N)) }
        hoops.forEach((h, i) => {
          const done = i < L.cleared, next = i === L.cleared
          h.mat.color.setHex(done ? GREEN : next ? AMBER : 0x3a4458)
          h.mat.opacity = next ? 0.6 + 0.4 * Math.abs(Math.sin(t * 2.4)) : 1
          h.mesh.scale.setScalar(next ? 1 + 0.04 * Math.sin(t * 2.4) : 1)
        })
        // Camera: flies in over the field once, then stays behind the figure. Drag sideways to look around.
        yaw += (yawTo - yaw) * Math.min(1, dt * 6)
        const k = still ? 1 : Math.min(1, t / 2.6), e = 1 - Math.pow(1 - k, 3)
        camAt.set(Math.sin(yaw) * 6.6, 15 - 11.2 * e, z + 14 - (14 - Math.cos(yaw) * 6.6) * e)
        lookAt.set(0, 1.9 * e, z - 26 + 18 * e)
        camera.position.copy(camAt); camera.lookAt(lookAt)
        renderer.render(scene, camera)
      }

      const fit = () => {
        const w = holder.clientWidth, h = holder.clientHeight
        if (w > 0 && h > 0) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix() }
      }
      fit()
      const ro = new ResizeObserver(fit); ro.observe(holder)
      const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting && !document.hidden }); io.observe(holder)
      const onVis = () => { if (document.hidden) visible = false }
      document.addEventListener('visibilitychange', onVis)
      let downX: number | null = null
      const down = (ev: PointerEvent) => { downX = ev.clientX }
      const move = (ev: PointerEvent) => { if (downX !== null) yawTo = Math.max(-0.8, Math.min(0.8, ((ev.clientX - downX) / holder.clientWidth) * 2)) }
      const up = () => { downX = null; yawTo = 0 }
      cv.addEventListener('pointerdown', down); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
      raf = requestAnimationFrame(frame)

      cleanup = () => {
        ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', onVis)
        cv.removeEventListener('pointerdown', down); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
        scene.traverse((o) => {
          const m = o as import('three').Mesh
          m.geometry?.dispose?.()
          const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []
          for (const mt of mats) { (mt as import('three').SpriteMaterial).map?.dispose?.(); mt.dispose?.() }
        })
        renderer.dispose()
      }
      if (dead) cleanup()
    })()
    return () => { dead = true; cancelAnimationFrame(raf); cleanup() }
  }, [applicants, days, trialDays, n, room, storeKey])

  const closeMs = closesAt ? Date.parse(closesAt) : NaN
  const hasClose = Number.isFinite(closeMs)
  const closeText = hasClose ? new Date(closeMs).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : ''
  const left = hasClose && now !== null ? closeMs - now : null

  return (
    <div className={`${CARD} overflow-hidden`}>
      <div className="flex items-center justify-between px-4 pb-2.5 pt-3.5">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8B95A7]">The Tournament</p>
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] tabular-nums text-[#525C70]">{days} rooms · {days} days</p>
      </div>

      {ok && (
        <div ref={box} className="relative h-[56vh] max-h-[540px] min-h-[360px] w-full bg-[#0B0E14]">
          <canvas ref={canvas} className="absolute inset-0 h-full w-full touch-pan-y" aria-label={`A hall of ${days} rooms, one per study day. You are at rank ${fmt(rank)} of ${fmt(applicants)}.`} role="img" />
          <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-start justify-between gap-2">
            <span className={`${CHIP} text-[#8B95A7]`}>Field {fmt(applicants)}</span>
            <span className={`${CHIP} text-[#F59E0B]`}>{fmt(Math.max(0, rank - 1))} ahead of you</span>
          </div>
          <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-end justify-between gap-2">
            {trialDays > 0 ? <span className={`${CHIP} text-[#F3F5F8]`}>Trial · days 1–{trialDays} open</span> : <span />}
            {left !== null && <span className={`${CHIP} ${left > 0 ? 'text-[#F59E0B]' : 'text-[#8B95A7]'}`}>{left > 0 ? `Entry closes in ${leftText(left)}` : 'Entry closed'}</span>}
          </div>
        </div>
      )}

      {/* Today's room: the tasks, as plain buttons */}
      <div className="border-t border-white/[0.08] p-3">
        <p className="px-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#8B95A7]">{dayLabel} · room tasks · {cleared}/{levels.length} cleared</p>
        <ul className="mt-2 space-y-2">
          {levels.map((l, i) => {
            const tone = l.state === 'cleared' ? 'border-[#10B981]/40 text-[#10B981]' : l.state === 'current' ? 'border-[#F59E0B]/60 text-[#F59E0B]' : 'border-white/[0.08] text-[#525C70]'
            return (
              <li key={l.key}>
                <button type="button" onClick={() => onOpen?.(l.key)}
                  className={`flex w-full items-center gap-3 rounded-lg border bg-[#1A2130] px-3 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] ${tone}`}>
                  <span className="font-mono text-[12px] uppercase tracking-[0.1em] tabular-nums">Task {pad(i + 1)}</span>
                  <span className={`min-w-0 flex-1 truncate text-[14px] font-medium ${l.state === 'locked' ? 'text-[#8B95A7]' : 'text-[#F3F5F8]'}`}>{l.title}</span>
                  <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.08em] tabular-nums">
                    {l.state === 'cleared' ? (l.gained > 0 ? `✓ +${fmt(l.gained)}` : '✓ Cleared') : l.state === 'current' ? (l.places > 0 ? `Next · +${fmt(l.places)}` : 'Next') : 'Locked'}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        {hasClose && (
          <p className="mt-2.5 px-1 text-[12px] leading-relaxed text-[#8B95A7]">
            This tournament is one cohort. Entry closes on {closeText}; after that no one new can join it.
          </p>
        )}
      </div>
    </div>
  )
}
