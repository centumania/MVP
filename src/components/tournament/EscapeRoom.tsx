'use client'

/**
 * The day's escape room — the game every tournament day is played in.
 *
 * The hub previews the player in third person; the mission itself is first person. The student's own avatar stands in a concrete-and-brick hall
 * lit through high windows. Each of the day's masterclasses is a steel vault
 * door with a lit sign beside it: red while sealed, cyan and pulsing for the
 * one to open next, swung open and green once cleared. A glowing trail on the
 * floor leads to the next door. The barred gate is the exit to the next day;
 * its bars rise only when every vault is open. A HUD shows the day, the time
 * left in it, rank in the field, streak, a minimap and the objective.
 *
 * Entering: the avatar walks in through the entry gate, the shutter slams down
 * behind it (thud, alarm, red light, camera shake) and the room is sealed. The
 * day's classes are listed on the board above the back wall and on each door.
 * A class is chosen inside the game: tap a door (or its number) and the avatar
 * walks to it; standing at the door brings up its panel with the open button.
 *
 * Phone first: tap to walk, drag to look around. Everything shown comes from
 * the server's records passed in.
 */
import { useEffect, useRef, useState } from 'react'
import type * as T from 'three'

export interface RoomTask { id: string; code: string; title: string; state: 'cleared' | 'current' | 'locked'; open: boolean }

const pad = (n: number) => String(n).padStart(2, '0')
const fmt = (n: number) => n.toLocaleString('en-IN')
const PANEL = 'rounded-lg border border-[#232f42] bg-[#080b10]/80 backdrop-blur-sm'
const RED = 0xef4444, CYAN = 0x38bdf8, GREEN = 0x10b981
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n))

// The hall, in metres: x from -HW to HW, z from FRONT (behind the start) to BACK.
const HW = 6, FRONT = 5.5, BACK = -12, WALL_H = 5.2

const SUBJECTS_TA: Record<string, string> = { Polity: 'அரசியல்', 'Ancient History': 'பண்டைய வரலாறு', 'Medieval History': 'இடைக்கால வரலாறு', 'Modern History': 'நவீன வரலாறு', Economy: 'பொருளாதாரம்', Geography: 'புவியியல்', Science: 'அறிவியல்' }
const SUBJECTS: Record<string, string> = { POL: 'Polity', ANC: 'Ancient History', MED: 'Medieval History', MOD: 'Modern History', ECO: 'Economy', GEO: 'Geography', SCI: 'Science' }

/** Where door i of n stands: up to three on the back wall, the rest down the left wall. */
function doorSlots(n: number) {
  const back = Math.min(3, n), left = n - back
  const out: { x: number; z: number; ry: number }[] = []
  const bx = back === 1 ? [0] : back === 2 ? [-2, 2] : [-3.7, 0, 3.7]
  for (const x of bx) out.push({ x, z: BACK + 0.35, ry: 0 })
  const lz = [-7.6, -4, -0.4, 3]
  for (let i = 0; i < left; i++) out.push({ x: -HW + 0.35, z: lz[i % lz.length], ry: Math.PI / 2 })
  return out
}

function istLeftToday(now: number) {
  const ist = now + 5.5 * 3600e3
  const end = Math.floor(ist / 86400e3 + 1) * 86400e3
  const s = Math.max(0, Math.floor((end - ist) / 1000))
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}

export function EscapeRoom({ dayNo, tasks, fieldSize, rank, streak, closesAt, locked, lockedText, nextDay, onOpen, onExit, mission, onEnter, onLeave, avatar, onAvatar }: {
  dayNo: number
  tasks: RoomTask[]
  fieldSize: number
  rank: number
  streak: number | null
  closesAt: string | null
  locked: boolean            // the whole room is shut (not started, not entered, or the trial has ended)
  lockedText?: string
  nextDay: number | null     // the day the exit leads to; null on the last day
  onOpen: (taskId: string) => void
  onExit?: () => void        // the next day's room is already open (the trial): the exit leads into it
  mission: boolean           // false = the hub's preview window; true = the full-screen mission, with movement
  onEnter: () => void
  onLeave: () => void
  avatar: 'm' | 'f'          // which of the two player figures walks the room
  onAvatar?: (a: 'm' | 'f') => void   // absent once the player's figure is fixed by their profile
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const mapRef = useRef<HTMLCanvasElement>(null)
  const promptRef = useRef<HTMLDivElement>(null)
  const [ok, setOk] = useState(true)
  const [now, setNow] = useState<number | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [near, setNear] = useState<string | null>(null)                       // the door the avatar is standing at
  const [phase, setPhase] = useState<'idle' | 'walkin' | 'sealed' | 'play'>('idle')
  const api = useRef<{ goTo: (id: string) => void } | null>(null)
  const cleared = tasks.filter((t) => t.state === 'cleared').length
  const live = useRef({ tasks, rank, locked, onOpen, onExit, mission, onLeave })
  useEffect(() => { live.current = { tasks, rank, locked, onOpen, onExit, mission, onLeave } }, [tasks, rank, locked, onOpen, onExit, mission, onLeave])
  useEffect(() => { if (!mission) return; const was = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = was } }, [mission])
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick, 0), id = setInterval(tick, 1000)
    return () => { clearTimeout(first); clearInterval(id) }
  }, [])
  useEffect(() => { if (!flash) return; const id = setTimeout(() => setFlash(null), 3200); return () => clearTimeout(id) }, [flash])

  const shape = tasks.map((t) => `${t.id}|${t.code}|${t.title}`).join('~')

  useEffect(() => {
    let dead = false, raf = 0
    let cleanup = () => {}
    ;(async () => {
      const THREE = await import('three')
      const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }, { RoomEnvironment }, { RoundedBoxGeometry }] = await Promise.all([
        import('three/examples/jsm/postprocessing/EffectComposer.js'),
        import('three/examples/jsm/postprocessing/RenderPass.js'),
        import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
        import('three/examples/jsm/postprocessing/OutputPass.js'),
        import('three/examples/jsm/environments/RoomEnvironment.js'),
        import('three/examples/jsm/geometries/RoundedBoxGeometry.js'),
      ])
      const cv = canvas.current, holder = box.current
      if (dead || !cv || !holder) return
      let renderer: T.WebGLRenderer
      try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' }) } catch { setOk(false); return }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6))
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.1
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = THREE.PCFSoftShadowMap
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches

      const scene = new THREE.Scene()
      scene.background = new THREE.Color(0x0b0d10)
      scene.fog = new THREE.FogExp2(0x0d0f12, 0.028)
      const pmrem = new THREE.PMREMGenerator(renderer)
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
      scene.environment = envTex
      scene.environmentIntensity = 0.35
      const camera = new THREE.PerspectiveCamera(66, 1, 0.05, 80)

      // ── Procedural textures (drawn on canvases; nothing downloaded) ────────
      const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())
      const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) => {
        const c = document.createElement('canvas'); c.width = w; c.height = h
        const g = c.getContext('2d')!; draw(g)
        const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace
        t.anisotropy = aniso; return t
      }
      let seed = 17
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
      const grain = (g: CanvasRenderingContext2D, w: number, h: number, n: number, a: number) => {
        for (let i = 0; i < n; i++) { const v = Math.floor(rnd() * 255); g.fillStyle = `rgba(${v},${v},${v},${a * rnd()})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2) }
      }
      const grime = (g: CanvasRenderingContext2D, w: number, h: number) => {
        const gr = g.createLinearGradient(0, h * 0.55, 0, h); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.45)')
        g.fillStyle = gr; g.fillRect(0, 0, w, h)
        for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(0,0,0,${0.04 + rnd() * 0.08})`; g.fillRect(rnd() * w, 0, 2 + rnd() * 10, h * (0.3 + rnd() * 0.7)) }
      }
      const brick = canvasTex(1024, 1024, (g) => {
        g.fillStyle = '#3b3532'; g.fillRect(0, 0, 1024, 1024)
        const bw = 128, bh = 52
        for (let r = 0; r * bh < 1024; r++) for (let c = -1; c * bw < 1024; c++) {
          const x = c * bw + (r % 2 ? bw / 2 : 0), y = r * bh
          const k = 0.75 + rnd() * 0.4, hue = rnd()
          g.fillStyle = `rgb(${Math.round((hue > 0.8 ? 120 : 98) * k)},${Math.round(70 * k)},${Math.round(56 * k)})`
          g.fillRect(x + 4, y + 4, bw - 8, bh - 8)
          g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x + 4, y + 4, bw - 8, 3)
        }
        grain(g, 1024, 1024, 50000, 0.18); grime(g, 1024, 1024)
      })
      brick.wrapS = brick.wrapT = THREE.RepeatWrapping
      const concrete = canvasTex(512, 512, (g) => {
        g.fillStyle = '#55585c'; g.fillRect(0, 0, 512, 512); grain(g, 512, 512, 30000, 0.2)
        for (let i = 0; i < 16; i++) { g.fillStyle = `rgba(0,0,0,${0.04 + rnd() * 0.1})`; g.beginPath(); g.ellipse(rnd() * 512, rnd() * 512, 20 + rnd() * 100, 10 + rnd() * 60, rnd() * 3, 0, 7); g.fill() }
        g.fillStyle = 'rgba(0,0,0,0.5)'; for (const [x, y] of [[64, 64], [448, 64], [64, 448], [448, 448]]) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill() }
        g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3; g.strokeRect(0, 0, 512, 512)
      })
      concrete.wrapS = concrete.wrapT = THREE.RepeatWrapping
      const floorTex = canvasTex(1024, 1024, (g) => {
        g.fillStyle = '#202326'; g.fillRect(0, 0, 1024, 1024)
        for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) { const v = 26 + rnd() * 10; g.fillStyle = `rgb(${v},${v + 2},${v + 4})`; g.fillRect(x * 256 + 3, y * 256 + 3, 250, 250) }
        grain(g, 1024, 1024, 40000, 0.14)
      })
      floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping
      const floorRough = canvasTex(1024, 1024, (g) => {
        g.fillStyle = 'rgb(120,120,120)'; g.fillRect(0, 0, 1024, 1024)
        for (let i = 0; i < 22; i++) { const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1); gr.addColorStop(0, 'rgba(18,18,18,0.95)'); gr.addColorStop(1, 'rgba(18,18,18,0)'); g.save(); g.translate(rnd() * 1024, rnd() * 1024); g.scale(60 + rnd() * 160, 30 + rnd() * 90); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore() }
        g.strokeStyle = 'rgb(200,200,200)'; g.lineWidth = 6; for (let i = 0; i <= 1024; i += 256) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 1024); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(1024, i); g.stroke() }
      }, false)
      floorRough.wrapS = floorRough.wrapT = THREE.RepeatWrapping
      const steelTex = canvasTex(256, 256, (g) => {
        g.fillStyle = '#5d6168'; g.fillRect(0, 0, 256, 256)
        for (let i = 0; i < 600; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.06})`; g.fillRect(0, rnd() * 256, 256, 1) }
        grain(g, 256, 256, 3000, 0.15)
        for (let i = 0; i < 10; i++) { g.fillStyle = `rgba(60,40,20,${rnd() * 0.15})`; g.beginPath(); g.arc(rnd() * 256, rnd() * 256, 4 + rnd() * 20, 0, 7); g.fill() }
      })
      const glowTex = canvasTex(128, 128, (g) => {
        const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
        g.fillStyle = gr; g.fillRect(0, 0, 128, 128)
      })
      const shaftTex = canvasTex(128, 512, (g) => {
        const gr = g.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, 'rgba(255,236,200,0.5)'); gr.addColorStop(1, 'rgba(255,236,200,0)')
        g.fillStyle = gr; g.fillRect(0, 0, 128, 512)
        const side = g.createLinearGradient(0, 0, 128, 0); side.addColorStop(0, 'rgba(0,0,0,1)'); side.addColorStop(0.2, 'rgba(0,0,0,0)'); side.addColorStop(0.8, 'rgba(0,0,0,0)'); side.addColorStop(1, 'rgba(0,0,0,1)')
        g.globalCompositeOperation = 'destination-out'; g.fillStyle = side; g.fillRect(0, 0, 128, 512)
      })
      const wrapText = (g: CanvasRenderingContext2D, text: string, maxW: number, max = 3) => {
        const words = text.split(/\s+/), lines: string[] = []; let line = ''
        for (const w of words) { const t = line ? `${line} ${w}` : w; if (g.measureText(t).width > maxW && line) { lines.push(line); line = w } else line = t }
        if (line) lines.push(line)
        return lines.slice(0, max)
      }
      const holoTex = (top: string, title: string, color: string) => canvasTex(640, 400, (g) => {
        g.fillStyle = 'rgba(6,30,34,0.55)'; g.fillRect(0, 0, 640, 400)
        g.fillStyle = color.replace(')', ',0.08)').replace('rgb', 'rgba'); for (let y = 0; y < 400; y += 5) g.fillRect(0, y, 640, 2)
        g.strokeStyle = color; g.lineWidth = 8; g.strokeRect(10, 10, 620, 380)
        g.lineWidth = 3; g.strokeRect(26, 26, 588, 348)
        g.fillStyle = color; g.font = '700 38px ui-monospace, Menlo, Consolas, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'
        g.fillText(top, 320, 72)
        g.fillStyle = '#eafffd'; g.font = '800 60px system-ui, -apple-system, Segoe UI, sans-serif'
        const lines = wrapText(g, title.toUpperCase(), 560)
        const y0 = 215 - ((lines.length - 1) * 70) / 2
        lines.forEach((l, i) => g.fillText(l, 320, y0 + i * 70))
      })
      const hexOf = (c: number) => `rgb(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255})`

      const std = (o: T.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o)
      const add = (parent: T.Object3D, geo: T.BufferGeometry, mat: T.Material | T.Material[], x = 0, y = 0, z = 0, shadow = false) => {
        const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); if (shadow) { m.castShadow = true; m.receiveShadow = true } parent.add(m); return m
      }
      const W = HW * 2, D = FRONT - BACK, CZ = (FRONT + BACK) / 2

      // ── The hall ──────────────────────────────────────────────────────────
      const floorMat = std({ map: floorTex, roughnessMap: floorRough, roughness: 0.85, metalness: 0.15 })
      floorTex.repeat.set(W / 4, D / 4); floorRough.repeat.set(W / 4, D / 4)
      const floor = add(scene, new THREE.PlaneGeometry(W, D), floorMat, 0, 0, CZ); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true
      const brickMat = (len: number) => { const t = brick.clone(); t.needsUpdate = true; t.repeat.set(len / 4, 0.85); return std({ map: t, roughness: 0.9 }) }
      const concMat = (u: number, v: number) => { const t = concrete.clone(); t.needsUpdate = true; t.repeat.set(u, v); return std({ map: t, roughness: 0.95 }) }
      const BRICK_H = 3.4
      const wall = (len: number, x: number, z: number, ry: number) => {
        const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g)
        const b = add(g, new THREE.PlaneGeometry(len, BRICK_H), brickMat(len), 0, BRICK_H / 2, 0); b.receiveShadow = true
        add(g, new THREE.PlaneGeometry(len, WALL_H - BRICK_H), concMat(len / 3, 0.6), 0, BRICK_H + (WALL_H - BRICK_H) / 2, 0)
        add(g, new THREE.BoxGeometry(len, 0.22, 0.16), concMat(len / 2, 0.1), 0, BRICK_H, 0.06)
        return g
      }
      wall(W, 0, BACK, 0)
      wall(W, 0, FRONT, Math.PI)
      wall(D, -HW, CZ, Math.PI / 2)
      const right = wall(D, HW, CZ, -Math.PI / 2)
      // ceiling, beams and the strip lights
      const ceil = add(scene, new THREE.PlaneGeometry(W, D), concMat(4, 6), 0, WALL_H, CZ); ceil.rotation.x = Math.PI / 2
      const beamMat = concMat(3, 0.3)
      for (let z = BACK + 2; z < FRONT; z += 4) add(scene, new THREE.BoxGeometry(W, 0.5, 0.45), beamMat, 0, WALL_H - 0.25, z)
      const tubeMat = new THREE.MeshBasicMaterial({ color: 0xe8f2ff })
      const housing = std({ color: 0x2a2d31, roughness: 0.6, metalness: 0.6 })
      for (const z of [BACK + 4, BACK + 8, BACK + 12]) for (const x of [-2.6, 2.6]) {
        add(scene, new THREE.BoxGeometry(0.28, 0.08, 1.7), housing, x, WALL_H - 0.55, z)
        add(scene, new THREE.BoxGeometry(0.12, 0.04, 1.6), tubeMat, x, WALL_H - 0.6, z)
      }
      for (const z of [BACK + 4, BACK + 10]) { const l = new THREE.PointLight(0xcfe0ff, 6, 11, 1.6); l.position.set(0, WALL_H - 0.8, z); scene.add(l) }
      // pillars along the walls
      const pillarMat = concMat(0.6, 2)
      for (const z of [BACK + 2.1, -6, 0.2]) for (const x of [-HW + 0.3, HW - 0.3]) add(scene, new THREE.BoxGeometry(0.6, WALL_H, 0.6), pillarMat, x, WALL_H / 2, z, true)
      // high windows on the right wall, the sun coming through them
      const paneMat = new THREE.MeshBasicMaterial({ color: 0xfff1d8 })
      const mullion = std({ color: 0x1a1c1f, roughness: 0.7, metalness: 0.5 })
      const winZ = [-8.6, -3.2, 2.2]
      for (const wz of winZ) {
        const lz = wz - CZ                                   // along the right wall (its local x is -z)
        add(right, new THREE.PlaneGeometry(2.6, 1.3), paneMat, -lz, 4.15, 0.02)
        for (let k = -2; k <= 2; k++) add(right, new THREE.BoxGeometry(0.05, 1.3, 0.06), mullion, -lz + k * 0.52, 4.15, 0.04)
        add(right, new THREE.BoxGeometry(2.6, 0.05, 0.06), mullion, -lz, 4.15, 0.04)
      }
      const sun = new THREE.DirectionalLight(0xffe2b8, 3.2)
      sun.position.set(HW + 6, 9, -1); sun.target.position.set(-1, 0, -3)
      sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03
      Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 30 })
      scene.add(sun, sun.target)
      scene.add(new THREE.HemisphereLight(0xa8b8d0, 0x1a1410, 0.45))
      const shaftMat = new THREE.MeshBasicMaterial({ map: shaftTex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
      for (const wz of winZ) {
        const s = add(scene, new THREE.PlaneGeometry(2.4, 7.5), shaftMat, HW - 2.3, 2.3, wz)
        s.rotation.set(0, Math.PI / 2, 0.75)
        const pool = add(scene, new THREE.PlaneGeometry(2.6, 1.8), new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffd9a0, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }), HW - 4.6, 0.01, wz)
        pool.rotation.x = -Math.PI / 2
      }

      // a study desk under the windows, with an open book glowing on it
      const desk = new THREE.Group(); desk.position.set(HW - 1.1, 0, -3.2); desk.rotation.y = -Math.PI / 2; scene.add(desk)
      const deskMat = std({ color: 0x3a3e44, roughness: 0.5, metalness: 0.7 })
      add(desk, new THREE.BoxGeometry(2.4, 0.06, 0.9), deskMat, 0, 0.92, 0, true)
      for (const x of [-1.1, 1.1]) for (const z of [-0.38, 0.38]) add(desk, new THREE.BoxGeometry(0.06, 0.92, 0.06), deskMat, x, 0.46, z, true)
      add(desk, new THREE.BoxGeometry(0.5, 0.7, 0.8), deskMat, 0.85, 0.45, 0, true)
      add(desk, new THREE.BoxGeometry(0.5, 0.03, 0.34), std({ color: 0xe9e2cf, roughness: 0.8 }), -0.2, 0.97, 0)
      const holoBook = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: CYAN, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }))
      holoBook.position.set(-0.2, 1.25, 0); holoBook.scale.set(0.8, 0.5, 1); desk.add(holoBook)
      for (let i = 0; i < 5; i++) add(desk, new THREE.BoxGeometry(0.22, 0.05 + rnd() * 0.04, 0.3), std({ color: [0x5b3a2a, 0x2d4a5a, 0x6a5a3a, 0x3a3a50, 0x4a2a2a][i], roughness: 0.8 }), 0.85, 0.97 + i * 0.06, 0)

      // ── Vault doors, one per masterclass ───────────────────────────────────
      const initial = live.current.tasks
      const slots = doorSlots(initial.length)
      const steel = std({ map: steelTex, roughness: 0.38, metalness: 0.85 })
      const darkSteel = std({ color: 0x24272b, roughness: 0.5, metalness: 0.8 })
      const DW = 1.7, DH = 2.5
      const hits: T.Mesh[] = []
      const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
      const doors = initial.map((t, i) => {
        const s = slots[i]
        const g = new THREE.Group(); g.position.set(s.x, 0, s.z); g.rotation.y = s.ry; scene.add(g)
        add(g, new RoundedBoxGeometry(0.34, DH + 0.4, 0.4, 2, 0.04), steel, -DW / 2 - 0.17, (DH + 0.4) / 2, 0, true)
        add(g, new RoundedBoxGeometry(0.34, DH + 0.4, 0.4, 2, 0.04), steel, DW / 2 + 0.17, (DH + 0.4) / 2, 0, true)
        add(g, new RoundedBoxGeometry(DW + 0.68, 0.34, 0.4, 2, 0.04), steel, 0, DH + 0.23, 0, true)
        const lightMat = new THREE.MeshBasicMaterial({ color: RED })
        add(g, new THREE.BoxGeometry(0.7, 0.07, 0.06), lightMat, 0, DH + 0.5, 0.18)
        add(g, new THREE.BoxGeometry(0.05, 1.0, 0.05), lightMat, -DW / 2 - 0.36, 1.3, 0.12)
        add(g, new THREE.BoxGeometry(0.05, 1.0, 0.05), lightMat, DW / 2 + 0.36, 1.3, 0.12)
        const inner = std({ color: 0x0a120e, emissive: GREEN, emissiveIntensity: 0, roughness: 1 })
        add(g, new THREE.BoxGeometry(DW, DH, 0.05), inner, 0, DH / 2, -0.35)
        const hinge = new THREE.Group(); hinge.position.set(-DW / 2, 0, 0.06); g.add(hinge)
        const slab = new THREE.Group(); slab.position.set(DW / 2, DH / 2, 0); hinge.add(slab)
        add(slab, new RoundedBoxGeometry(DW, DH, 0.24, 3, 0.05), steel, 0, 0, 0, true)
        add(slab, new RoundedBoxGeometry(DW - 0.3, DH - 0.36, 0.06, 2, 0.03), darkSteel, 0, 0, 0.13)
        add(slab, new RoundedBoxGeometry(DW - 0.46, DH - 0.52, 0.06, 2, 0.03), steel, 0, 0, 0.16)
        const wheel = new THREE.Group(); wheel.position.set(0, 0.05, 0.22); slab.add(wheel)
        add(wheel, new THREE.TorusGeometry(0.3, 0.035, 10, 40), steel)
        add(wheel, new THREE.CylinderGeometry(0.08, 0.08, 0.08, 20), darkSteel).rotation.x = Math.PI / 2
        for (let k = 0; k < 3; k++) { const sp = add(wheel, new THREE.CylinderGeometry(0.018, 0.018, 0.6, 8), steel); sp.rotation.z = (k / 3) * Math.PI }
        const dial = add(slab, new THREE.CylinderGeometry(0.09, 0.09, 0.05, 24), darkSteel, 0.42, 0.42, 0.2); dial.rotation.x = Math.PI / 2
        for (const y of [-0.8, 0, 0.8]) {
          const bolt = add(slab, new THREE.CylinderGeometry(0.05, 0.05, 0.36, 12), steel, DW / 2 - 0.1, y, 0.12); bolt.rotation.z = Math.PI / 2
          add(slab, new RoundedBoxGeometry(0.2, 0.16, 0.08, 1, 0.02), darkSteel, -DW / 2 + 0.2, y, 0.16)
        }
        for (const y of [-0.85, 0.85]) add(g, new THREE.CylinderGeometry(0.07, 0.07, 0.34, 14), darkSteel, -DW / 2 - 0.02, DH / 2 + y, 0.16)
        const sign = new THREE.Group(); sign.position.set(DW / 2 + 1.05, 0, 0.55); sign.rotation.y = -0.35; g.add(sign)
        add(sign, new RoundedBoxGeometry(0.42, 1.0, 0.32, 2, 0.04), darkSteel, 0, 0.5, 0, true)
        const padMat = new THREE.MeshBasicMaterial({ color: RED })
        add(sign, new THREE.BoxGeometry(0.3, 0.02, 0.18), padMat, 0, 1.01, 0)
        const holoMat = new THREE.MeshBasicMaterial({ map: holoTex(`DOOR ${pad(i + 1)} · ${t.code}`, t.title, hexOf(RED)), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
        const holo = add(sign, new THREE.PlaneGeometry(1.25, 0.78), holoMat, 0, 1.62, 0)
        const lamp = new THREE.PointLight(RED, 5, 5, 1.7); lamp.position.set(0.3, DH * 0.85, 1.1); g.add(lamp)
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: RED, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }))
        halo.position.set(0, DH + 0.5, 0.3); halo.scale.set(1.4, 0.5, 1); g.add(halo)
        const hit = add(g, new THREE.BoxGeometry(DW + 2.6, DH + 1.2, 1.2), hitMat, 0.8, (DH + 1.2) / 2, 0.5)
        hit.userData.kind = 'door'; hit.userData.id = t.id; hits.push(hit)
        const rot = new THREE.Matrix4().makeRotationY(s.ry), at = new THREE.Vector3(s.x, 0, s.z)
        const front = new THREE.Vector3(0, 0, 1.55).applyMatrix4(rot).add(at)
        const prompt = new THREE.Vector3(0, DH + 0.9, 0.4).applyMatrix4(rot).add(at)
        return { id: t.id, code: t.code, title: t.title, n: i + 1, x: s.x, z: s.z, ry: s.ry, front, prompt, hinge, wheel, lightMat, padMat, holoMat, holo, inner, lamp, halo, open: 0, state: '' }
      })

      // ── The exit gate on the right wall ────────────────────────────────────
      const GATE_Z = -10.2
      const gate = new THREE.Group(); gate.position.set(HW - 0.35, 0, GATE_Z); gate.rotation.y = -Math.PI / 2; scene.add(gate)
      const GW = 1.9, GH = 2.7
      add(gate, new RoundedBoxGeometry(0.3, GH + 0.3, 0.4, 2, 0.04), steel, -GW / 2 - 0.15, (GH + 0.3) / 2, 0, true)
      add(gate, new RoundedBoxGeometry(0.3, GH + 0.3, 0.4, 2, 0.04), steel, GW / 2 + 0.15, (GH + 0.3) / 2, 0, true)
      add(gate, new RoundedBoxGeometry(GW + 0.6, 0.3, 0.4, 2, 0.04), steel, 0, GH + 0.15, 0, true)
      const gateInner = std({ color: 0x0c0f12, emissive: 0xfff1d6, emissiveIntensity: 0, roughness: 1 })
      add(gate, new THREE.BoxGeometry(GW, GH, 0.05), gateInner, 0, GH / 2, -0.3)
      const bars = new THREE.Group(); gate.add(bars)
      const barMat = new THREE.MeshBasicMaterial({ color: 0x7a1d18 })
      for (let k = 0; k < 7; k++) add(bars, new THREE.CylinderGeometry(0.035, 0.035, GH - 0.1, 10), barMat, -GW / 2 + 0.16 + k * ((GW - 0.32) / 6), GH / 2, 0.06)
      for (const y of [0.25, GH - 0.25]) add(bars, new THREE.BoxGeometry(GW, 0.08, 0.06), darkSteel, 0, y, 0.06)
      const exitSignMat = new THREE.MeshBasicMaterial({ map: holoTex('EXIT', nextDay ? `DAY ${pad(nextDay)}` : 'FINAL', hexOf(RED)), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
      add(gate, new THREE.PlaneGeometry(1.2, 0.75), exitSignMat, 0, GH + 0.8, 0.2)
      const gateLight = new THREE.PointLight(0xfff1d6, 0, 8, 1.5); gateLight.position.set(0, GH / 2, 1); gate.add(gateLight)
      const gateHit = add(gate, new THREE.BoxGeometry(GW + 0.6, GH + 1.4, 1), hitMat, 0, (GH + 1.4) / 2, 0.4)
      gateHit.userData.kind = 'exit'; hits.push(gateHit)
      const gateFront = new THREE.Vector3(HW - 1.9, 0, GATE_Z)
      const gatePrompt = new THREE.Vector3(HW - 0.6, GH + 1.4, GATE_Z)

      // ── The entry gate on the front wall: open while the avatar walks in, then its shutter slams down ──
      const EG_W = 2.6, EG_H = 3.0
      const egate = new THREE.Group(); egate.position.set(0, 0, FRONT - 0.3); egate.rotation.y = Math.PI; scene.add(egate)
      add(egate, new RoundedBoxGeometry(0.36, EG_H + 0.36, 0.5, 2, 0.04), steel, -EG_W / 2 - 0.18, (EG_H + 0.36) / 2, 0, true)
      add(egate, new RoundedBoxGeometry(0.36, EG_H + 0.36, 0.5, 2, 0.04), steel, EG_W / 2 + 0.18, (EG_H + 0.36) / 2, 0, true)
      add(egate, new RoundedBoxGeometry(EG_W + 0.72, 0.36, 0.5, 2, 0.04), steel, 0, EG_H + 0.18, 0, true)
      add(egate, new THREE.PlaneGeometry(EG_W, EG_H), new THREE.MeshBasicMaterial({ color: 0xfff1d6 }), 0, EG_H / 2, -0.12)   // daylight outside
      const shutter = new THREE.Group(); egate.add(shutter)
      add(shutter, new RoundedBoxGeometry(EG_W, EG_H, 0.16, 2, 0.03), steel, 0, EG_H / 2, 0.06, true)
      for (let k = 1; k < 6; k++) add(shutter, new THREE.BoxGeometry(EG_W - 0.1, 0.05, 0.04), darkSteel, 0, k * (EG_H / 6), 0.15)
      const hazard = canvasTex(256, 32, (g) => { g.fillStyle = '#f59e0b'; g.fillRect(0, 0, 256, 32); g.fillStyle = '#111'; for (let x = -32; x < 256; x += 32) { g.beginPath(); g.moveTo(x, 32); g.lineTo(x + 16, 32); g.lineTo(x + 32, 0); g.lineTo(x + 16, 0); g.closePath(); g.fill() } })
      add(shutter, new THREE.BoxGeometry(EG_W, 0.26, 0.18), std({ map: hazard, roughness: 0.6 }), 0, 0.14, 0.07)
      const entryLight = new THREE.PointLight(0xfff1d6, 0, 10, 1.4); entryLight.position.set(0, 1.7, 1.4); egate.add(entryLight)
      const entrySignMat = new THREE.MeshBasicMaterial({ map: holoTex('ENTRY', 'SEALED', hexOf(RED)), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
      add(egate, new THREE.PlaneGeometry(1.4, 0.86), entrySignMat, 0, EG_H + 0.85, 0.25)
      const alarm = new THREE.PointLight(RED, 0, 34, 1.1); alarm.position.set(0, WALL_H - 0.7, CZ + 2); scene.add(alarm)

      // ── The day's board above the back wall: every class of the day and where it stands ──
      const boardMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
      add(scene, new THREE.PlaneGeometry(8.4, 1.3), boardMat, 0, 4.02, BACK + 0.45)
      const drawBoard = () => {
        boardMat.map?.dispose()
        boardMat.map = canvasTex(1680, 260, (g) => {
          g.fillStyle = 'rgba(6,20,30,0.6)'; g.fillRect(0, 0, 1680, 260)
          g.strokeStyle = hexOf(CYAN); g.lineWidth = 5; g.strokeRect(4, 4, 1672, 252)
          g.textBaseline = 'middle'; g.textAlign = 'left'
          g.fillStyle = hexOf(CYAN); g.font = '700 30px ui-monospace, Menlo, Consolas, monospace'
          g.fillText(`DAY ${pad(dayNo)} // CLASSES IN THIS ROOM`, 28, 38)
          const n = Math.max(1, doors.length), cw = 1640 / n
          doors.forEach((d, i) => {
            const x = 20 + i * cw, c = hexOf(colorOf(d.state || 'locked'))
            g.strokeStyle = c; g.lineWidth = 3; g.strokeRect(x + 6, 66, cw - 12, 178)
            g.fillStyle = c; g.font = '800 44px ui-monospace, Menlo, Consolas, monospace'; g.fillText(pad(d.n), x + 22, 100)
            g.font = '700 22px ui-monospace, Menlo, Consolas, monospace'
            g.fillText(d.state === 'cleared' ? 'OPEN' : d.state === 'current' ? 'NEXT' : 'SEALED', x + 92, 92)
            g.fillStyle = '#9fb3c8'; g.fillText(d.code, x + 92, 116)
            g.fillStyle = '#eafffd'; g.font = `700 ${n > 4 ? 24 : 28}px system-ui, -apple-system, Segoe UI, sans-serif`
            wrapText(g, d.title, cw - 44, 3).forEach((l, k) => g.fillText(l, x + 22, 158 + k * 32))
          })
        })
        boardMat.needsUpdate = true
      }

      // ── The avatar ──────────────────────────────────────────────────────
      // two figures: a man (curly hair, beard, mustard sleeveless top, jeans) and a woman (long hair, red kurta, scarf)
      const female = avatar === 'f'
      const hoodie = std({ color: female ? 0xa3202c : 0xc79a34, roughness: 0.85 })
      const pants = std({ color: female ? 0x16171b : 0x2a3446, roughness: 0.9 })
      const skin = std({ color: 0x8a5a3c, roughness: 0.6 })
      const hair = std({ color: female ? 0x0e0e10 : 0x2a1b12, roughness: 0.9 })
      const sleeve = female ? hoodie : skin
      const accent = new THREE.MeshBasicMaterial({ color: CYAN })
      const shoeMat = std({ color: 0x33373d, roughness: 0.6 }), sole = std({ color: 0xd8dadc, roughness: 0.7 })
      const you = new THREE.Group(); scene.add(you)
      const body = new THREE.Group(); you.add(body)
      const part = (p: T.Object3D, geo: T.BufferGeometry, m: T.Material, x: number, y: number, z: number) => add(p, geo, m, x, y, z, true)
      // the avatar faces -z in its own frame; its back (and the backpack) is +z
      const torso = part(body, new THREE.CapsuleGeometry(0.19, 0.34, 6, 14), hoodie, 0, 1.27, 0); torso.scale.set(1.18, 1, 0.78)
      part(body, new THREE.SphereGeometry(0.19, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), hoodie, 0, 1.47, 0.02).scale.set(1, 0.55, 0.85)
      part(body, new THREE.CylinderGeometry(0.055, 0.06, 0.1, 10), skin, 0, 1.56, 0)
      const head = part(body, new THREE.SphereGeometry(0.11, 18, 14), skin, 0, 1.68, -0.01); head.scale.set(0.92, 1.08, 1)
      part(body, new THREE.SphereGeometry(0.118, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 1.7, 0.01).scale.set(0.96, 1.05, 1.04)
      if (female) {
        part(body, new RoundedBoxGeometry(0.22, 0.46, 0.07, 3, 0.03), hair, 0, 1.5, 0.105)                     // hair down the back
        for (const x of [-0.105, 0.105]) part(body, new THREE.CapsuleGeometry(0.035, 0.2, 4, 8), hair, x, 1.6, 0.03)
        const scarf = std({ color: 0x5c0f18, roughness: 0.8 })
        part(body, new THREE.TorusGeometry(0.12, 0.04, 8, 20), scarf, 0, 1.5, 0).rotation.x = Math.PI / 2
        part(body, new RoundedBoxGeometry(0.09, 0.34, 0.03, 2, 0.01), scarf, -0.09, 1.32, -0.15)
        part(body, new THREE.CylinderGeometry(0.2, 0.27, 0.52, 14), hoodie, 0, 0.8, 0).scale.set(1.12, 1, 0.82)   // the kurta's skirt
      } else {
        for (let k = 0; k < 26; k++) { const a = rnd() * Math.PI * 2, up = rnd() * 1.25; part(body, new THREE.SphereGeometry(0.036 + rnd() * 0.014, 8, 6), hair, Math.sin(a) * Math.sin(up) * 0.115, 1.71 + Math.cos(up) * 0.115, 0.01 + Math.cos(a) * Math.sin(up) * 0.12) }
        part(body, new THREE.SphereGeometry(0.1, 14, 8, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.45), hair, 0, 1.665, -0.022).scale.set(0.93, 1.05, 1)   // beard
      }
      // the face (on -z): eyes, brows, and a bindi for the woman
      const eyeW = std({ color: 0xf2efe9, roughness: 0.4 }), dark = std({ color: 0x120c08, roughness: 0.5 })
      for (const x of [-0.04, 0.04]) {
        part(body, new THREE.SphereGeometry(0.017, 10, 8), eyeW, x, 1.695, -0.108).scale.set(1.25, 0.8, 0.5)
        part(body, new THREE.SphereGeometry(0.0095, 8, 6), dark, x, 1.695, -0.117)
        part(body, new THREE.BoxGeometry(0.042, 0.009, 0.012), hair, x, 1.722, -0.112).rotation.z = x < 0 ? -0.12 : 0.12
      }
      part(body, new THREE.ConeGeometry(0.014, 0.04, 6), skin, 0, 1.672, -0.122).rotation.x = -0.5
      if (female) { part(body, new THREE.SphereGeometry(0.006, 6, 5), std({ color: 0x8a0f1a }), 0, 1.728, -0.116); part(body, new THREE.BoxGeometry(0.036, 0.008, 0.008), std({ color: 0xb5565f }), 0, 1.64, -0.106) }
      you.scale.setScalar(female ? 0.95 : 1)
      // The hub's preview shows the player as a realistic full-body cut-out (public/avatars), always
      // turned to the viewer; inside the mission the 3D figure above walks the room.
      const cutH = 1.8, cutW = cutH * (female ? 360 / 900 : 334 / 900)
      const cutMat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.35, color: 0xd9d9d9, side: THREE.DoubleSide, toneMapped: false })
      const cut = new THREE.Mesh(new THREE.PlaneGeometry(cutW, cutH), cutMat); cut.position.y = cutH / 2; cut.visible = false; you.add(cut)
      let cutReady = false
      new THREE.TextureLoader().load(female ? '/avatars/female.webp' : '/avatars/male.webp', (tx) => { tx.colorSpace = THREE.SRGBColorSpace; cutMat.map = tx; cutMat.needsUpdate = true; cutReady = true })
      part(body, new RoundedBoxGeometry(0.34, 0.42, 0.16, 3, 0.05), std({ color: 0x1d2027, roughness: 0.75 }), 0, 1.28, 0.2)
      part(body, new RoundedBoxGeometry(0.26, 0.14, 0.06, 2, 0.02), std({ color: 0x272b33, roughness: 0.75 }), 0, 1.16, 0.3)
      add(body, new THREE.BoxGeometry(0.3, 0.02, 0.01), accent, 0, 1.42, 0.285)
      for (const x of [-0.12, 0.12]) part(body, new THREE.BoxGeometry(0.045, 0.42, 0.03), std({ color: 0x15171b }), x, 1.32, -0.13)
      add(body, new THREE.BoxGeometry(0.02, 0.26, 0.01), accent, 0.1, 1.3, -0.155)
      part(body, new THREE.CylinderGeometry(0.17, 0.15, 0.14, 14), hoodie, 0, 1.02, 0).scale.set(1.15, 1, 0.8)
      const limb = (x: number, y: number) => { const g = new THREE.Group(); g.position.set(x, y, 0); body.add(g); return g }
      const armL = limb(-0.25, 1.45), armR = limb(0.25, 1.45)
      const foreL = new THREE.Group(), foreR = new THREE.Group()
      for (const [a, f, sx] of [[armL, foreL, -1], [armR, foreR, 1]] as const) {
        a.rotation.z = sx * 0.12
        part(a, new THREE.CapsuleGeometry(female ? 0.06 : 0.072, 0.22, 4, 10), sleeve, 0, -0.16, 0)
        f.position.set(0, -0.32, 0); a.add(f)
        part(f, new THREE.CapsuleGeometry(female ? 0.05 : 0.06, 0.2, 4, 10), skin, 0, -0.13, 0)
        part(f, new THREE.SphereGeometry(0.052, 10, 8), skin, 0, -0.3, 0)
      }
      const legL = limb(-0.1, 0.95), legR = limb(0.1, 0.95)
      const shinL = new THREE.Group(), shinR = new THREE.Group()
      for (const [l, s, sx] of [[legL, shinL, -1], [legR, shinR, 1]] as const) {
        part(l, new THREE.CapsuleGeometry(0.085, 0.32, 4, 10), pants, 0, -0.22, 0)
        part(l, new RoundedBoxGeometry(0.05, 0.13, 0.12, 1, 0.02), pants, sx * 0.09, -0.24, 0)
        s.position.set(0, -0.44, 0); l.add(s)
        part(s, new THREE.CapsuleGeometry(0.07, 0.3, 4, 10), pants, 0, -0.2, 0)
        part(s, new RoundedBoxGeometry(0.12, 0.09, 0.27, 2, 0.03), shoeMat, 0, -0.43, -0.04)
        part(s, new THREE.BoxGeometry(0.125, 0.025, 0.28), sole, 0, -0.475, -0.04)
        add(s, new THREE.BoxGeometry(0.01, 0.02, 0.12), accent, sx * 0.063, -0.42, -0.02)
      }
      const ringMat = new THREE.MeshBasicMaterial({ color: GREEN, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })
      const ring = add(you, new THREE.RingGeometry(0.42, 0.48, 40), ringMat, 0, 0.015, 0)
      ring.rotation.x = -Math.PI / 2

      // ── The glowing trail on the floor ────────────────────────────────────
      const trailMat = new THREE.MeshBasicMaterial({ color: GREEN, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
      const endRing = add(scene, new THREE.RingGeometry(0.34, 0.42, 40), trailMat, 0, 0.02, 0); endRing.rotation.x = -Math.PI / 2
      let trail: T.Mesh | null = null, trailKey = ''
      const curveTo = (from: T.Vector3, to: T.Vector3) => {
        const mid = from.clone().lerp(to, 0.5), dir = to.clone().sub(from)
        const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar(Math.min(1.6, dir.length() * 0.22))
        mid.add(side)
        return new THREE.CatmullRomCurve3([from.clone().setY(0.03), mid.setY(0.03), to.clone().setY(0.03)])
      }
      const setTrail = (curve: T.CatmullRomCurve3 | null, key: string) => {
        if (key === trailKey) return; trailKey = key
        if (trail) { scene.remove(trail); trail.geometry.dispose(); trail = null }
        endRing.visible = !!curve
        if (!curve) return
        trail = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.03, 6, false), trailMat); scene.add(trail)
        const e = curve.getPoint(1); endRing.position.set(e.x, 0.02, e.z)
      }

      // dust in the light
      const DUST = still ? 0 : 500
      const dustGeo = new THREE.BufferGeometry(), dustPos = new Float32Array(DUST * 3)
      for (let i = 0; i < DUST; i++) { dustPos[i * 3] = -HW + rnd() * W; dustPos[i * 3 + 1] = rnd() * WALL_H; dustPos[i * 3 + 2] = BACK + rnd() * D }
      dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
      const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ map: glowTex, size: 0.025, color: 0xffe9c8, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }))
      scene.add(dust)

      // ── Post: bloom so the lights glow ────────────────────────────────────
      const composer = new EffectComposer(renderer)
      composer.addPass(new RenderPass(scene, camera))
      const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.45, 0.82)
      composer.addPass(bloom)
      composer.addPass(new OutputPass())

      // ── Movement, camera and taps ─────────────────────────────────────────
      you.position.set(0, 0, 1.8)
      let heading = 0           // facing -z, the back wall
      let walking: { curve: T.CatmullRomCurve3; len: number; s: number; then: (() => void) | null; face: number } | null = null
      let autoFor: string | null = null   // the door the player has already been walked to on their own
      let camYaw = 0, camYawTo = 0, camPitch = 0.22, camPitchTo = 0.22, userLook = -10
      let visible = true, dragging = false, sx = 0, sy = 0, syaw = 0, spitch = 0, moved = 0
      const keys = new Set<string>()
      // the walk-in: entry >= 0 while it plays (seconds since the mission was entered)
      let entry = -1, gateUp = 0, slammed = false, shake = 0, alarmT = 0, wasMission = false, nearId: string | null = null, signUp = false
      const WALK_IN = 2.8, START_Z = FRONT - 1.0
      const cineAt = new THREE.Vector3(1.9, 1.4, -0.9), cineLook = new THREE.Vector3(0, 1.5, FRONT), followLook = new THREE.Vector3()
      let ac: AudioContext | null = null
      const arm = () => { try { ac = ac ?? new AudioContext(); void ac.resume() } catch { /* no sound on this device */ } }
      const boom = () => {
        const a = ac; if (!a || a.state !== 'running') return
        const n = a.currentTime
        const o = a.createOscillator(), og = a.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(95, n); o.frequency.exponentialRampToValueAtTime(30, n + 0.5)
        og.gain.setValueAtTime(0.9, n); og.gain.exponentialRampToValueAtTime(0.001, n + 0.75); o.connect(og).connect(a.destination); o.start(n); o.stop(n + 0.8)
        const buf = a.createBuffer(1, Math.floor(a.sampleRate * 0.45), a.sampleRate), ch = buf.getChannelData(0)
        for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / ch.length, 3)
        const src = a.createBufferSource(), ng = a.createGain(); src.buffer = buf; ng.gain.value = 0.5; src.connect(ng).connect(a.destination); src.start(n)
        for (let k = 0; k < 5; k++) {
          const b = a.createOscillator(), bg = a.createGain(), at = n + 0.55 + k * 0.42; b.type = 'square'; b.frequency.value = k % 2 ? 470 : 620
          bg.gain.setValueAtTime(0.0001, at); bg.gain.linearRampToValueAtTime(0.06, at + 0.03); bg.gain.linearRampToValueAtTime(0.0001, at + 0.3)
          b.connect(bg).connect(a.destination); b.start(at); b.stop(at + 0.32)
        }
      }
      const t0 = performance.now(); let prev = t0
      const camPos = new THREE.Vector3(), look = new THREE.Vector3(), fwd = new THREE.Vector3(), side = new THREE.Vector3(), proj = new THREE.Vector3()
      const colorOf = (s: string) => (s === 'cleared' ? GREEN : s === 'current' ? CYAN : RED)
      const nextDoor = () => {
        const L = live.current
        if (L.locked) return null
        const id = L.tasks.find((t) => t.state === 'current')?.id
        return doors.find((d) => d.id === id) ?? null
      }
      const walkTo = (to: T.Vector3, face: number, then: (() => void) | null) => {
        const curve = curveTo(you.position.clone(), to)
        walking = { curve, len: Math.max(0.01, curve.getLength()), s: 0, then, face }
        setTrail(curve, `walk:${to.x.toFixed(2)},${to.z.toFixed(2)}`)
      }
      // the minimap
      const toMap = (x: number, z: number) => [20 + ((x + HW) / W) * 80, 6 + ((z - BACK) / D) * 108] as const
      let mapAt = 0
      const drawMap = (allOpen: boolean) => {
        const mapG = mapRef.current?.getContext('2d')   // the minimap exists only in mission mode
        if (!mapG) return
        mapG.clearRect(0, 0, 120, 120)
        const [x0, y0] = toMap(-HW, BACK), [x1, y1] = toMap(HW, FRONT)
        mapG.fillStyle = 'rgba(40,46,56,0.9)'; mapG.fillRect(x0, y0, x1 - x0, y1 - y0)
        mapG.strokeStyle = 'rgba(160,170,185,0.8)'; mapG.lineWidth = 2; mapG.strokeRect(x0, y0, x1 - x0, y1 - y0)
        for (const d of doors) { const [mx, my] = toMap(d.x, d.z); mapG.fillStyle = hexOf(colorOf(d.state)); mapG.fillRect(mx - 4, my - 4, 8, 8) }
        const [gx, gy] = toMap(HW - 0.2, GATE_Z); mapG.fillStyle = allOpen ? hexOf(GREEN) : 'rgba(255,59,48,0.6)'; mapG.fillRect(gx - 3, gy - 6, 4, 12)
        const [ux, uy] = toMap(you.position.x, you.position.z)
        mapG.save(); mapG.translate(ux, uy); mapG.rotate(-heading); mapG.fillStyle = hexOf(GREEN)
        mapG.beginPath(); mapG.moveTo(0, -7); mapG.lineTo(5, 5); mapG.lineTo(0, 2); mapG.lineTo(-5, 5); mapG.closePath(); mapG.fill(); mapG.restore()
      }
      const promptEl = promptRef.current

      const frame = (ts: number) => {
        raf = requestAnimationFrame(frame)
        if (!visible) { prev = ts; return }
        const dt = Math.min(0.05, (ts - prev) / 1000); prev = ts
        const t = (ts - t0) / 1000, L = live.current
        const byId = new Map(L.tasks.map((x) => [x.id, x]))
        if (L.mission !== wasMission) {
          wasMission = L.mission; autoFor = null
          let seen = false
          try { seen = sessionStorage.getItem(`cm-entered-${dayNo}`) === '1' } catch { /* private mode */ }
          if (L.mission && !L.locked && !still && !seen) {
            try { sessionStorage.setItem(`cm-entered-${dayNo}`, '1') } catch { /* private mode */ }
            entry = 0; slammed = false; gateUp = 1; shake = 0; walking = null; trailKey = ''
            you.position.set(0, 0, START_Z); heading = 0; camYaw = camYawTo = 0
            setPhase('walkin')
          } else { entry = -1; gateUp = 0; alarmT = 0; setPhase(L.mission ? 'play' : 'idle') }
        }
        shutter.position.y = gateUp * EG_H * 0.97
        entryLight.intensity = 16 * gateUp
        if ((gateUp > 0.5) !== signUp) { signUp = gateUp > 0.5; entrySignMat.map?.dispose(); entrySignMat.map = holoTex('ENTRY', signUp ? `DAY ${pad(dayNo)}` : 'SEALED', hexOf(signUp ? GREEN : RED)); entrySignMat.needsUpdate = true }
        alarmT = Math.max(0, alarmT - dt); shake = Math.max(0, shake - dt * 1.3)
        alarm.intensity = alarmT > 0 ? 46 * Math.abs(Math.sin(t * 9)) * Math.min(1, alarmT) : 0
        let done = 0, boardDirty = !boardMat.map
        for (const d of doors) {
          const s = L.locked ? 'locked' : byId.get(d.id)?.state ?? 'locked'
          if (s === 'cleared') done++
          if (s !== d.state) {
            d.state = s; const c = colorOf(s)
            d.lightMat.color.setHex(c); d.padMat.color.setHex(c); d.lamp.color.setHex(c); d.halo.material.color.setHex(c)
            d.holoMat.map?.dispose(); d.holoMat.map = holoTex(`DOOR ${pad(d.n)} · ${d.code}`, d.title, hexOf(c)); d.holoMat.needsUpdate = true
            boardDirty = true
          }
          const want = s === 'cleared' ? 1 : 0
          d.open += (want - d.open) * Math.min(1, dt * (still ? 60 : 1.8))
          d.hinge.rotation.y = -1.45 * d.open
          d.wheel.rotation.z = d.open * 4
          d.inner.emissiveIntensity = 1.4 * d.open
          const pulse = s === 'current' ? 0.5 + 0.5 * Math.abs(Math.sin(t * 2.4)) : 1
          d.lamp.intensity = s === 'current' ? 4 + 6 * pulse : s === 'cleared' ? 6 : 2.5
          d.halo.material.opacity = s === 'current' ? 0.35 + 0.5 * pulse : 0.55
          d.holo.position.y = 1.62 + (still ? 0 : Math.sin(t * 1.5 + d.n) * 0.02)
        }
        if (boardDirty) drawBoard()
        const allOpen = doors.length > 0 && done === doors.length
        bars.position.y += ((allOpen ? GH - 0.2 : 0) - bars.position.y) * Math.min(1, dt * (still ? 60 : 0.9))
        barMat.color.setHex(allOpen ? GREEN : 0x7a1d18)
        gateInner.emissiveIntensity = allOpen ? 1.8 : 0
        gateLight.intensity = allOpen ? 10 : 0
        if (allOpen !== (exitSignMat.userData.open === true)) {
          exitSignMat.userData.open = allOpen
          exitSignMat.map?.dispose(); exitSignMat.map = holoTex('EXIT', nextDay ? `DAY ${pad(nextDay)}` : 'FINAL', hexOf(allOpen ? GREEN : RED)); exitSignMat.needsUpdate = true
        }

        // walking along the trail
        let moving = false
        if ((!L.mission || entry >= 0) && keys.size) keys.clear()
        if (walking && (keys.has('w') || keys.has('s'))) { walking = null; trailKey = '' }
        if (entry >= 0) {
          // walk in through the gate; it slams shut behind; look back at it; then the room is yours
          entry += dt
          if (entry < WALK_IN) { you.position.set(0, 0, START_Z + (2.0 - START_Z) * (entry / WALK_IN)); moving = true }
          else {
            if (!slammed) { slammed = true; shake = 1; alarmT = 3.2; boom(); setPhase('sealed') }
            gateUp = Math.max(0, gateUp - dt * 8)
            const h = entry - WALK_IN, want = h > 0.3 && h < 1.6 ? Math.PI * 0.82 : 0
            heading += (want - heading) * Math.min(1, dt * 6)
          }
          if (entry > WALK_IN + 2.7) { entry = -1; heading = 0; camYaw = camYawTo = 0; setPhase('play') }
        } else if (walking) {
          walking.s = Math.min(walking.len, walking.s + dt * (still ? 99 : 2.4))
          const u = walking.s / walking.len
          const p = walking.curve.getPointAt(u)
          const tan = walking.curve.getTangentAt(Math.min(0.999, u))
          you.position.set(p.x, 0, p.z)
          const want = Math.atan2(tan.x, tan.z) + Math.PI
          heading += Math.atan2(Math.sin(want - heading), Math.cos(want - heading)) * Math.min(1, dt * 10)
          moving = u < 1
          if (!moving) { const then = walking.then; if (!Number.isNaN(walking.face)) heading = walking.face; walking = null; trailKey = ''; if (then) setTimeout(then, 280) }
        } else {
          if (keys.size) {
            // W/S walk along the way the avatar faces, A/D turn; the camera follows
            const turn = (keys.has('a') ? 1 : 0) - (keys.has('d') ? 1 : 0), go = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0)
            heading += turn * dt * 2.4
            if (go) {
              you.position.x = clamp(you.position.x - Math.sin(heading) * go * dt * 3.2, -HW + 0.7, HW - 0.7)
              you.position.z = clamp(you.position.z - Math.cos(heading) * go * dt * 3.2, BACK + 1.1, FRONT - 1.0)
              moving = true
            }
            if (turn || go) { camYawTo = heading; userLook = -10 }
          }
          const nd = nextDoor()
          const target = nd ? nd.front : allOpen && nextDay ? gateFront : null
          setTrail(target ? curveTo(you.position.clone(), target) : null, target ? `idle:${target.x},${target.z}:${you.position.x.toFixed(1)},${you.position.z.toFixed(1)}` : 'none')
        }
        you.rotation.y = heading
        // in the hub's preview the player faces the viewer; in the mission they face the room
        body.rotation.y += ((L.mission ? 0 : Math.PI) - body.rotation.y) * Math.min(1, dt * 5)
        const w = moving ? t * 8.5 : 0, sw = moving ? Math.sin(w) : 0
        legL.rotation.x = sw * 0.6; legR.rotation.x = -sw * 0.6
        shinL.rotation.x = moving ? Math.max(0, -Math.sin(w)) * 0.9 : 0; shinR.rotation.x = moving ? Math.max(0, Math.sin(w)) * 0.9 : 0
        armL.rotation.x = -sw * 0.5; armR.rotation.x = sw * 0.5
        foreL.rotation.x = moving ? -0.45 : -0.2; foreR.rotation.x = moving ? -0.45 : -0.2
        body.position.y = moving ? Math.abs(Math.cos(w)) * 0.04 : Math.sin(t * 1.8) * 0.006
        ringMat.opacity = 0.5 + 0.4 * Math.abs(Math.sin(t * 2.5))
        trailMat.opacity = 0.55 + 0.35 * Math.abs(Math.sin(t * 2.2))
        if (DUST) { const p = dustGeo.attributes.position as T.BufferAttribute; for (let i = 0; i < DUST; i++) { let y = p.getY(i) + dt * 0.04; if (y > WALL_H) y = 0; p.setY(i, y) } p.needsUpdate = true }

        // camera: over the right shoulder, following the avatar; drag to look around
        if (dragging) userLook = t
        if (!dragging && t - userLook > 2.5) camYawTo = heading
        camYaw += Math.atan2(Math.sin(camYawTo - camYaw), Math.cos(camYawTo - camYaw)) * Math.min(1, dt * (dragging ? 10 : 2.2))
        camPitch += (camPitchTo - camPitch) * Math.min(1, dt * 6)
        const intro = still ? 1 : Math.min(1, t / 2.4), e = 1 - Math.pow(1 - intro, 3)
        fwd.set(-Math.sin(camYaw), 0, -Math.cos(camYaw))
        side.set(-fwd.z, 0, fwd.x)
        const tall = camera.aspect < 0.8, dist = (tall ? 4.6 : 3.0) + (1 - e) * 4, h = (tall ? 1.9 : 1.5) + Math.sin(camPitch) * 2.2 + (1 - e) * 2
        camPos.copy(you.position).addScaledVector(fwd, -dist).addScaledVector(side, 0.6).setY(h)
        camPos.x = Math.max(-HW + 0.4, Math.min(HW - 0.4, camPos.x)); camPos.z = Math.max(BACK + 0.4, Math.min(FRONT - 0.75, camPos.z))
        followLook.copy(you.position).addScaledVector(fwd, 3.5).addScaledVector(side, 0.6).setY(1.35)
        if (!L.mission && entry < 0) {
          // the hub's preview: the player stands centred, facing the viewer, the vault doors behind
          camPos.copy(you.position).addScaledVector(fwd, tall ? -3.4 : -2.7).setY(1.45); followLook.copy(you.position).setY(tall ? 0.95 : 0.8)
        }
        if (L.mission) {
          // first person (owner, 20 Dec 2026): the room is seen through the player's own eyes,
          // so the walk-in, the doors and the exit are all met at eye level
          const eye = 1.6 * you.scale.y + (moving ? Math.sin(t * 9) * 0.025 : 0)
          camPos.copy(you.position).setY(eye)
          followLook.copy(camPos).addScaledVector(fwd, 4).setY(eye - (camPitch - 0.22) * 4)
        }
        if (entry >= 0 && !L.mission) {
          // watched from inside the room, then the camera swings round behind the avatar
          const k0 = clamp((entry - (WALK_IN + 1.5)) / 1.2, 0, 1), k = k0 * k0 * (3 - 2 * k0)
          camera.position.lerpVectors(cineAt, camPos, k); look.lerpVectors(cineLook, followLook, k)
        } else { camera.position.copy(camPos); look.copy(followLook) }
        if (shake > 0) { camera.position.x += (Math.random() - 0.5) * 0.14 * shake; camera.position.y += (Math.random() - 0.5) * 0.14 * shake }
        camera.lookAt(look)
        cut.visible = cutReady && !L.mission && entry < 0; body.visible = !cut.visible && !L.mission; ring.visible = !L.mission
        if (cut.visible) cut.lookAt(camera.position.x, you.position.y + cutH / 2, camera.position.z)

        // the "tap to enter" prompt over the next door
        if (promptEl) {
          const nd = nextDoor()
          const at = nd ? nd.prompt : allOpen && nextDay ? gatePrompt : null
          let show = false
          if (at && !walking && L.mission && entry < 0 && nearId !== nd?.id) {
            proj.copy(at).project(camera)
            if (proj.z < 1 && Math.abs(proj.x) < 1 && Math.abs(proj.y) < 1) {
              show = true
              promptEl.style.transform = `translate(${((proj.x + 1) / 2) * holder.clientWidth}px, ${((1 - proj.y) / 2) * holder.clientHeight}px) translate(-50%, -100%)`
              promptEl.textContent = nd ? `▼ NEXT · DOOR ${pad(nd.n)}` : `▼ EXIT · DAY ${pad(nextDay ?? 0)}`
            }
          }
          promptEl.style.opacity = show ? '1' : '0'
        }
        if (ts - mapAt > 120) {
          mapAt = ts; drawMap(allOpen)
          // which door the avatar is standing at: its panel (with the open button) shows in the HUD
          let nid: string | null = null
          if (L.mission && entry < 0 && !walking) { let best = 2.3; for (const d of doors) { const m = Math.hypot(d.front.x - you.position.x, d.front.z - you.position.z); if (m < best) { best = m; nid = d.id } } }
          if (nid !== nearId) { nearId = nid; setNear(nid) }
          // no tap needed: once inside, the player walks to the next sealed vault on their own
          // (once per door, so tapping another door or walking away is still theirs to do)
          if (L.mission && entry < 0 && !walking && !L.locked) { const nd = nextDoor(); if (nd && autoFor !== nd.id) { autoFor = nd.id; if (nearId !== nd.id) walkTo(nd.front, nd.ry, null) } }
        }
        composer.render(dt)
      }

      const fit = () => {
        const wd = holder.clientWidth, ht = holder.clientHeight
        if (wd > 0 && ht > 0) {
          renderer.setSize(wd, ht, false); composer.setSize(wd, ht)
          bloom.resolution.set(Math.round(wd / 2), Math.round(ht / 2))
          camera.aspect = wd / ht; camera.fov = wd / ht < 0.8 ? 72 : 58; camera.updateProjectionMatrix()
        }
      }
      fit()
      const ro = new ResizeObserver(fit); ro.observe(holder)
      const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting && !document.hidden }); io.observe(holder)
      const onVis = () => { visible = !document.hidden }
      document.addEventListener('visibilitychange', onVis)

      const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
      const tryExit = () => {
        if (!doors.length || !doors.every((d) => d.state === 'cleared')) { setFlash('The exit opens when every vault door in this room is open.'); return }
        walkTo(gateFront, -Math.PI / 2, () => { const go = live.current.onExit; if (go) go(); else setFlash(nextDay ? `Day ${pad(nextDay)} opens on its own day. Come back then.` : 'This was the last room.') })
      }
      // choosing a class: the avatar walks to its door; the door's panel then offers the open button
      const enterDoor = (d: (typeof doors)[number]) => {
        if (live.current.locked) { live.current.onOpen(d.id); return }
        if (nearId === d.id) { live.current.onOpen(d.id); return }
        walkTo(d.front, d.ry, null)
      }
      api.current = { goTo: (id) => { const d = doors.find((x) => x.id === id); if (d && entry < 0 && live.current.mission) enterDoor(d) } }
      const down = (ev: PointerEvent) => { dragging = true; sx = ev.clientX; sy = ev.clientY; syaw = camYaw; spitch = camPitchTo; moved = 0 }
      const move = (ev: PointerEvent) => {
        if (!dragging) return
        const dx = ev.clientX - sx, dy = ev.clientY - sy; moved = Math.max(moved, Math.abs(dx) + Math.abs(dy))
        if (moved > 8) { camYawTo = syaw + (dx / holder.clientWidth) * 3.2; camPitchTo = Math.max(0.02, Math.min(0.6, spitch + (dy / holder.clientHeight) * 0.9)) }
      }
      const up = (ev: PointerEvent) => {
        if (!dragging) return
        dragging = false
        if (moved > 8 || walking || !live.current.mission || entry >= 0) return
        const r = cv.getBoundingClientRect()
        ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
        ray.setFromCamera(ndc, camera)
        const hit = ray.intersectObjects(hits, false)[0]
        if (!hit) {
          // a tap on the floor: walk there
          const fp = new THREE.Vector3()
          if (ray.ray.intersectPlane(floorPlane, fp)) walkTo(fp.set(clamp(fp.x, -HW + 0.7, HW - 0.7), 0, clamp(fp.z, BACK + 1.1, FRONT - 1.0)), NaN, null)
          return
        }
        if (hit.object.userData.kind === 'exit') { tryExit(); return }
        const d = doors.find((x) => x.id === hit.object.userData.id)
        if (d) enterDoor(d)
      }
      const KEY: Record<string, string> = { arrowup: 'w', arrowdown: 's', arrowleft: 'a', arrowright: 'd' }
      const keyDown = (ev: KeyboardEvent) => {
        if (!live.current.mission) return
        const k = KEY[ev.key.toLowerCase()] ?? ev.key.toLowerCase()
        if (k.length === 1 && 'wasd'.includes(k)) { keys.add(k); ev.preventDefault() }
        else if (k === 'escape') live.current.onLeave()
        else if (k === 'e' && !walking && entry < 0) {
          const near = doors.map((d) => ({ d, m: Math.hypot(d.front.x - you.position.x, d.front.z - you.position.z) })).sort((a, b) => a.m - b.m)[0]
          if (near && near.m < 2.4) enterDoor(near.d)
          else if (Math.hypot(gateFront.x - you.position.x, gateFront.z - you.position.z) < 2.4) tryExit()
          else setFlash('Walk up to a vault door, then press E.')
        }
      }
      const keyUp = (ev: KeyboardEvent) => { keys.delete(KEY[ev.key.toLowerCase()] ?? ev.key.toLowerCase()) }
      window.addEventListener('keydown', keyDown); window.addEventListener('keyup', keyUp); window.addEventListener('pointerdown', arm)
      const cancel = () => { dragging = false }
      cv.addEventListener('pointerdown', down); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel)
      raf = requestAnimationFrame(frame)

      cleanup = () => {
        ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', onVis)
        cv.removeEventListener('pointerdown', down); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel)
        window.removeEventListener('keydown', keyDown); window.removeEventListener('keyup', keyUp); window.removeEventListener('pointerdown', arm)
        api.current = null; void ac?.close().catch(() => {})
        scene.traverse((o) => {
          const m = o as T.Mesh
          m.geometry?.dispose?.()
          const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []
          for (const mt of mats) { (mt as T.MeshStandardMaterial).map?.dispose?.(); mt.dispose?.() }
        })
        for (const tx of [brick, concrete, floorTex, floorRough, steelTex, glowTex, shaftTex, hazard]) tx.dispose()
        envTex.dispose(); pmrem.dispose(); composer.dispose(); renderer.dispose()
      }
      if (dead) cleanup()
    })()
    return () => { dead = true; cancelAnimationFrame(raf); cleanup() }
  }, [shape, dayNo, nextDay, avatar])

  const subject = [...new Set(tasks.map((t) => SUBJECTS[t.code.replace(/[^A-Z].*$/, '')]).filter(Boolean))].join(' · ')
  const next = tasks.findIndex((t) => t.state === 'current')
  const objective = locked
    ? lockedText ?? 'This room is locked.'
    : cleared === tasks.length && tasks.length > 0
      ? nextDay ? (onExit ? `All ${tasks.length} vaults open. Walk through the exit into Day ${pad(nextDay)}.` : `All ${tasks.length} vaults open. The exit to Day ${pad(nextDay)} is unlocked; it opens on its day.`) : 'All vaults open. This was the final room.'
      : `Open all ${tasks.length} ${subject ? subject + ' ' : ''}vault doors today.${next >= 0 ? ` Walk to Door ${pad(next + 1)}: ${tasks[next].title}.` : ''}`
  const nearIdx = tasks.findIndex((t) => t.id === near), nearTask = nearIdx >= 0 ? tasks[nearIdx] : null
  const closeMs = closesAt ? Date.parse(closesAt) : NaN
  const entryLeft = Number.isFinite(closeMs) && now !== null ? closeMs - now : null

  const subjectTa = [...new Set(tasks.map((t) => SUBJECTS_TA[SUBJECTS[t.code.replace(/[^A-Z].*$/, '')]]).filter(Boolean))].join(' · ')
  const allOpen = cleared === tasks.length && tasks.length > 0

  if (!ok) return null
  return (
    <div ref={box} className={mission ? 'fixed inset-0 z-50 bg-[#080b10]' : 'relative h-[56vh] max-h-[560px] min-h-[340px] w-full overflow-hidden rounded-xl border border-[#10b981]/50 bg-[#080b10] shadow-[0_0_32px_rgba(16,185,129,0.12)]'}>
      <canvas ref={canvas} className="absolute inset-0 h-full w-full touch-none select-none"
        aria-label={`The Day ${dayNo} escape room: ${tasks.length} vault doors, ${cleared} open. You are at rank ${fmt(rank)} of ${fmt(fieldSize)}.`} role="img" />

      {!mission && (
        <>
          {/* viewport corner brackets */}
          {['left-2 top-2 border-l-2 border-t-2', 'right-2 top-2 border-r-2 border-t-2', 'left-2 bottom-2 border-l-2 border-b-2', 'right-2 bottom-2 border-r-2 border-b-2'].map((c) => <span key={c} aria-hidden="true" className={`pointer-events-none absolute h-5 w-5 border-[#10b981] ${c}`} />)}
          {onAvatar && <div className="absolute right-3 top-12 flex overflow-hidden rounded-md border border-[#232f42] bg-[#080b10]/80 font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] backdrop-blur-sm" role="group" aria-label="Choose your player">
            {(['m', 'f'] as const).map((a) => (
              <button key={a} type="button" aria-pressed={avatar === a} onClick={() => onAvatar(a)}
                className={`px-2.5 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-white ${avatar === a ? 'bg-[#10b981] text-[#04130d]' : 'text-[#8B95A7]'}`}>{a === 'm' ? 'Male' : 'Female'}</button>
            ))}
          </div>}
          <p className="pointer-events-none absolute left-4 top-3 font-mono text-[10px] uppercase tracking-[0.16em] text-[#38bdf8]">Safehouse · Day {pad(dayNo)} · {cleared}/{tasks.length} vaults</p>
          <div className="absolute inset-x-0 bottom-4 flex flex-col items-center gap-1.5 px-4">
            {locked
              ? <p className="rounded-lg border border-[#ef4444]/50 bg-[#080b10]/85 px-4 py-2.5 text-center text-[13.5px] text-[#F3F5F8] backdrop-blur-sm"><span className="mr-2 font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#ef4444]">Locked</span>{lockedText ?? 'This room is locked.'}</p>
              : <button type="button" onClick={onEnter} className="rounded-lg bg-[#10b981] px-6 py-3 font-mono text-[14px] font-bold uppercase tracking-[0.1em] text-[#04130d] shadow-[0_0_24px_rgba(16,185,129,0.55)] outline-none focus-visible:ring-2 focus-visible:ring-white">Enter Day {pad(dayNo)} escape mission</button>}
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#8B95A7]">Launch arena // {locked ? 'locked' : allOpen ? 'cleared' : 'ready'}</p>
          </div>
        </>
      )}

      {mission && (
        <>
          <button type="button" onClick={onLeave} className={`${PANEL} absolute left-2.5 top-2.5 px-3 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#F3F5F8] outline-none focus-visible:ring-2 focus-visible:ring-[#10b981]`}>← Hub</button>

          <div className="pointer-events-none absolute right-2.5 top-2.5 flex w-[46%] max-w-[220px] flex-col gap-1.5 font-mono tabular-nums">
            <div className={`${PANEL} px-2.5 py-1.5`}>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#F3F5F8]">CentuMania · Day {pad(dayNo)}</p>
              <p className="text-[22px] font-bold leading-tight text-[#f59e0b]">{now === null ? '--:--:--' : istLeftToday(now)}</p>
              <p className="text-[9.5px] uppercase tracking-[0.1em] text-[#8B95A7]">left today</p>
            </div>
            <div className={`${PANEL} space-y-0.5 px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.06em]`}>
              <p className="flex justify-between text-[#38bdf8]"><span>Rank</span><span>#{fmt(rank)}</span></p>
              <p className="flex justify-between text-[#8B95A7]"><span>Field</span><span>{fmt(fieldSize)}</span></p>
              <p className="flex justify-between text-[#f59e0b]"><span>Streak</span><span>x{streak ?? 0}</span></p>
            </div>
            <div className={`${PANEL} px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] ${allOpen ? 'text-[#10b981]' : 'text-[#F3F5F8]'}`}>
              Vault shield {cleared}/{tasks.length}
              <div className="mt-1 flex h-1 overflow-hidden rounded-full bg-[#232f42]"><div className="bg-[#10b981]" style={{ width: `${tasks.length ? (cleared / tasks.length) * 100 : 0}%` }} /></div>
            </div>
          </div>

          <div className="pointer-events-none absolute bottom-2.5 left-2.5 overflow-hidden rounded-lg border border-[#232f42] bg-[#080b10]/80 backdrop-blur-sm">
            <canvas ref={mapRef} width={120} height={120} className="block h-[92px] w-[92px] md:h-[120px] md:w-[120px]" aria-hidden="true" />
            <div className="flex h-1"><div className="bg-[#10b981]" style={{ width: `${tasks.length ? (cleared / tasks.length) * 100 : 0}%` }} /><div className="flex-1 bg-[#38bdf8]/30" /></div>
          </div>

          <div className="pointer-events-none absolute bottom-3 left-[112px] right-2.5 md:left-1/2 md:right-auto md:w-[min(640px,60vw)] md:-translate-x-1/2">
            <div className="rounded-md border-l-2 border-[#10b981] bg-black/70 px-3 py-2">
              <p className="text-[13px] leading-snug text-[#F3F5F8]">{flash ?? objective}</p>
              {subjectTa && !flash && <p className="mt-0.5 text-[12px] leading-snug text-[#8B95A7]" style={{ fontFamily: 'var(--font-ta), "Noto Sans Tamil", sans-serif' }}>இன்றைய பணி · {subjectTa}</p>}
            </div>
            <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.1em] text-[#8B95A7]"><span className="md:hidden">You walk to the next vault on your own · tap a number for another door · drag to look</span><span className="hidden md:inline">W A S D move · E at a door · drag look · Esc hub</span>
              {entryLeft !== null && entryLeft > 0 && <span className="ml-2 text-[#f59e0b]">Entry closes in {Math.floor(entryLeft / 86400e3)}d {Math.floor((entryLeft % 86400e3) / 3600e3)}h</span>}</p>
          </div>

          {/* the day's doors, chosen inside the game: tap a number and the avatar walks to that door */}
          {!locked && phase === 'play' && (
            <div className="absolute left-2.5 top-14 flex flex-col gap-1.5" role="group" aria-label="Walk to a door">
              {tasks.map((t, i) => {
                const tone = t.state === 'cleared' ? '#10b981' : t.state === 'current' ? '#38bdf8' : '#ef4444'
                return (
                  <button key={t.id} type="button" onClick={() => api.current?.goTo(t.id)} aria-label={`Walk to door ${i + 1}: ${t.title}`}
                    className="flex max-w-[44vw] items-center gap-1.5 rounded-md border bg-[#080b10]/80 px-2 py-1.5 text-left font-mono text-[11px] font-semibold uppercase tracking-[0.06em] outline-none backdrop-blur-sm focus-visible:ring-2 focus-visible:ring-white md:max-w-[260px]"
                    style={{ borderColor: near === t.id ? tone : `${tone}66`, color: tone }}>
                    <span>{pad(i + 1)}</span><span aria-hidden="true">{t.state === 'cleared' ? '✓' : t.state === 'current' ? '▶' : '■'}</span>
                    <span className="hidden truncate normal-case tracking-normal text-[#F3F5F8] md:inline">{t.title}</span>
                  </button>
                )
              })}
            </div>
          )}

          {/* standing at a door: its class, and the one button that opens it */}
          {!locked && phase === 'play' && nearTask && (
            <div className="absolute inset-x-3 bottom-[104px] rounded-lg border bg-[#080b10]/90 p-3 backdrop-blur-sm md:inset-x-auto md:left-1/2 md:w-[440px] md:-translate-x-1/2"
              style={{ borderColor: nearTask.state === 'cleared' ? '#10b981' : nearTask.state === 'current' ? '#38bdf8' : '#ef4444' }}>
              <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#38bdf8]">Door {pad(nearIdx + 1)} · {nearTask.code}</p>
              <p className="mt-0.5 text-[16px] font-semibold leading-snug text-[#F3F5F8]">{nearTask.title}</p>
              {nearTask.state === 'locked'
                ? <p className="mt-2 text-[13px] text-[#ef4444]">Sealed. Clear Door {pad(Math.max(1, next + 1))} first.</p>
                : !nearTask.open
                  ? <p className="mt-2 text-[13px] text-[#f59e0b]">This class is not loaded yet.</p>
                  : <button type="button" onClick={() => onOpen(nearTask.id)} className="mt-2.5 w-full rounded-lg bg-[#10b981] px-4 py-3 font-mono text-[13.5px] font-bold uppercase tracking-[0.08em] text-[#04130d] shadow-[0_0_20px_rgba(16,185,129,0.5)] outline-none focus-visible:ring-2 focus-visible:ring-white">
                      {nearTask.state === 'cleared' ? 'Open this class again' : 'Open the vault · start the class'}
                    </button>}
            </div>
          )}

          {/* the gate has just slammed shut */}
          {phase === 'sealed' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center" style={{ boxShadow: 'inset 0 0 140px rgba(239,68,68,0.6)' }} role="status">
              <div className="rounded-lg border border-[#ef4444] bg-[#080b10]/85 px-5 py-3 text-center backdrop-blur-sm">
                <p className="font-mono text-[22px] font-bold uppercase tracking-[0.16em] text-[#ef4444]">Gate sealed</p>
                <p className="mt-1 text-[13.5px] text-[#F3F5F8]">Day {pad(dayNo)} · {tasks.length} vaults. The exit opens when all are open.</p>
              </div>
            </div>
          )}

          {locked && (
            <div className="pointer-events-none absolute inset-x-6 top-[38%] rounded-lg border border-[#ef4444]/50 bg-[#080b10]/80 px-4 py-3 text-center backdrop-blur-sm">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#ef4444]">Room locked</p>
              <p className="mt-1 text-[14px] text-[#F3F5F8]">{lockedText ?? 'This room is locked.'}</p>
            </div>
          )}
        </>
      )}

      <div ref={promptRef} className="pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded-md border border-[#10b981]/60 bg-[#04201F]/80 px-2 py-1 font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#10b981] opacity-0 backdrop-blur-sm transition-opacity" />
    </div>
  )
}
