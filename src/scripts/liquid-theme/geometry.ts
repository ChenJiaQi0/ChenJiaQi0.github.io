import type { LiquidPhase } from './types'

export interface LiquidGeometryFrame {
  clipPathD: string
  rimPathD: string
  phase: LiquidPhase
  fillRatio: number
  waveEnergy: number
}

export interface LiquidGeometryInput {
  progress: number
  originX: number
  originY: number
  width: number
  height: number
  seed?: number
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

const easeInQuad = (t: number) => t * t

const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

const fmt = (n: number) => n.toFixed(1)

function ellipseSubpath(cx: number, cy: number, rx: number, ry: number): string {
  if (rx <= 0.6 || ry <= 0.6) return ''
  const x0 = fmt(cx - rx)
  const y0 = fmt(cy)
  const rxf = fmt(rx)
  const ryf = fmt(ry)
  return `M${x0},${y0}a${rxf},${ryf} 0 1,0 ${fmt(rx * 2)},0a${rxf},${ryf} 0 1,0 ${fmt(-rx * 2)},0Z`
}

function teardropSubpath(cx: number, cy: number, rx: number, ry: number): string {
  if (rx <= 0.6 || ry <= 0.6) return ''
  const topY = cy - ry * 1.35
  const botY = cy + ry
  return [
    `M${fmt(cx)},${fmt(topY)}`,
    `C${fmt(cx + rx * 0.65)},${fmt(cy - ry * 0.35)} ${fmt(cx + rx)},${fmt(cy + ry * 0.25)} ${fmt(cx + rx)},${fmt(cy + ry * 0.32)}`,
    `A${fmt(rx)},${fmt(ry * 0.68)} 0 1,1 ${fmt(cx - rx)},${fmt(cy + ry * 0.32)}`,
    `C${fmt(cx - rx)},${fmt(cy + ry * 0.25)} ${fmt(cx - rx * 0.65)},${fmt(cy - ry * 0.35)} ${fmt(cx)},${fmt(topY)}Z`,
  ].join(' ')
}

export function resolveLiquidPhase(progress: number): LiquidPhase {
  if (progress <= 0) return 'idle'
  if (progress >= 1) return 'complete'
  if (progress < 0.22) return 'pouring'
  if (progress < 0.36) return 'splash'
  if (progress < 0.52) return 'pooling'
  return 'rising'
}

/**
 * Computes a unified SVG path string (stream + falling droplets + impact splash +
 * rising wave surface) plus a subtle surface rim highlight path.
 * Pure math — performs zero DOM reads so it can run safely inside a single rAF loop.
 */
export function buildLiquidGeometry(input: LiquidGeometryInput): LiquidGeometryFrame {
  const p = clamp(input.progress, 0, 1)
  const width = Math.max(1, input.width)
  const height = Math.max(1, input.height)
  const originX = clamp(input.originX, 20, width - 20)
  const originY = clamp(input.originY, 0, height * 0.85)
  const fallDist = Math.max(48, height - originY)
  const seed = input.seed ?? 0

  const phase = resolveLiquidPhase(p)

  // Fully covered fast path at completion
  if (p >= 0.999) {
    return {
      clipPathD: `M-4,-4H${fmt(width + 4)}V${fmt(height + 4)}H-4Z`,
      rimPathD: '',
      phase: 'complete',
      fillRatio: 1,
      waveEnergy: 0,
    }
  }

  const parts: string[] = []
  let rimPathD = ''

  // Time parameter in radians for continuous organic oscillation
  const time = p * 18.5 + seed

  // --- Pool rise curve ---
  // Starts accumulating at impact (p = 0.22) and clears the top of viewport by p = 0.97
  const poolT = clamp((p - 0.22) / 0.76, 0, 1)
  const fillRatio = poolT <= 0 ? 0 : easeInOutCubic(poolT)
  // Overshoot slightly past y=0 so even wave troughs fully clear the top edge
  const overfill = 54
  const baseSurfaceY = height + 8 - fillRatio * (height + overfill + 8)

  // Impact ripple strength peaks right after impact (p ~ 0.24) and decays smoothly
  const impactAge = Math.max(0, p - 0.22)
  const impactEnvelope = impactAge > 0 ? Math.exp(-impactAge * 6.5) * smoothstep(0.21, 0.245, p) : 0
  const calmTail = 1 - smoothstep(0.86, 0.98, p)
  const waveAmpBase = (clamp(height * 0.024, 10, 24) * smoothstep(0.22, 0.34, p) + 14 * impactEnvelope) * calmTail
  const waveEnergy = clamp((waveAmpBase / 24) * (poolT > 0 ? 1 : 0.25), 0, 1)

  const sampleWaveY = (x: number): number => {
    const nx = x / width
    const distFromImpact = Math.abs(x - originX)
    const spreadMask = smoothstep(0.22, 0.36, p)
    // Early pool mounds near the impact X and spreads across the full width
    const spreadWidth = Math.max(width * 0.14, width * smoothstep(0.21, 0.39, p) * 1.25)
    const spreadFalloff = Math.exp(-Math.pow(distFromImpact / spreadWidth, 2.2))
    const edgeDrop = (1 - spreadMask) * (1 - spreadFalloff) * 44

    const w1 = Math.sin(nx * Math.PI * 3.2 - time * 1.45) * waveAmpBase * 0.62
    const w2 = Math.sin(nx * Math.PI * 5.8 + time * 2.05 + 1.1) * waveAmpBase * 0.28
    const w3 = Math.sin(nx * Math.PI * 9.5 - time * 2.6 + 2.3) * waveAmpBase * 0.14

    // Local radial ripple emanating from the impact point
    const rippleWave =
      impactEnvelope > 0.005
        ? Math.cos(distFromImpact * 0.045 - impactAge * 36) *
          Math.exp(-distFromImpact / (width * 0.32 + 40)) *
          18 *
          impactEnvelope
        : 0

    // Slight splash depression right at the impact core immediately on hit
    const crater =
      impactEnvelope > 0.01
        ? Math.exp(-Math.pow(distFromImpact / 46, 2)) * 12 * impactEnvelope * Math.sin(impactAge * 26)
        : 0

    return baseSurfaceY + edgeDrop + w1 + w2 + w3 + rippleWave + crater
  }

  // --- 1. Pouring stream from button downward ---
  // Stream extends from p = 0..0.22, continues feeding until the rising surface swallows originY
  const streamExtendT = clamp(p / 0.22, 0, 1)
  const streamFade = 1 - smoothstep(0.58, 0.78, p)
  const surfaceAtOrigin = poolT > 0 ? sampleWaveY(originX) : height + 40

  if (streamFade > 0.01 && surfaceAtOrigin > originY + 6) {
    const rawTipY =
      streamExtendT < 1
        ? originY + fallDist * easeInQuad(streamExtendT)
        : Math.min(height + 12, surfaceAtOrigin + 14)

    const tipY = Math.max(originY + 8, rawTipY)
    const segCount = 16
    const nozzleRadius = clamp(width * 0.014, 7, 13) * (0.45 + 0.55 * streamFade)

    const leftPts: Array<[number, number]> = []
    const rightPts: Array<[number, number]> = []

    for (let i = 0; i <= segCount; i++) {
      const s = i / segCount
      const y = originY + (tipY - originY) * s
      // Natural sway increases slightly down the stream
      const swayAmp = clamp(width * 0.015, 5, 14) * Math.sin(s * Math.PI) * (0.65 + 0.35 * streamFade)
      const cx =
        originX +
        Math.sin(s * 7.2 - time * 2.3) * swayAmp +
        Math.cos(s * 12.5 - time * 3.1) * swayAmp * 0.28

      // Neck tapers from button, pinches gently mid-stream, bulges near leading tip
      const neckFlare = Math.pow(1 - s, 3) * nozzleRadius * 0.95
      const neckWave = 1 + 0.26 * Math.sin(s * 11 - time * 2.8)
      const bodyRadius = nozzleRadius * (0.48 + 0.24 * (1 - s)) * neckWave
      const tipBulge =
        streamExtendT < 1
          ? Math.pow(s, 4) * nozzleRadius * 0.95
          : Math.pow(s, 3) * nozzleRadius * 0.85 * smoothstep(0.22, 0.32, p)

      const r = Math.max(2.2, (bodyRadius + neckFlare + tipBulge) * streamFade)
      leftPts.push([cx - r, y])
      rightPts.push([cx + r, y])
    }

    const streamPath: string[] = [
      `M${fmt(leftPts[0][0])},${fmt(leftPts[0][1])}`,
    ]
    for (let i = 1; i < leftPts.length; i++) {
      streamPath.push(`L${fmt(leftPts[i][0])},${fmt(leftPts[i][1])}`)
    }
    // Rounded leading tip
    const lastL = leftPts[leftPts.length - 1]
    const lastR = rightPts[rightPts.length - 1]
    const tipMidX = (lastL[0] + lastR[0]) * 0.5
    const tipCap = Math.max(4, (lastR[0] - lastL[0]) * 0.6)
    streamPath.push(`Q${fmt(tipMidX)},${fmt(tipY + tipCap)} ${fmt(lastR[0])},${fmt(lastR[1])}`)

    for (let i = rightPts.length - 2; i >= 0; i--) {
      streamPath.push(`L${fmt(rightPts[i][0])},${fmt(rightPts[i][1])}`)
    }
    // Slight curved cap tucked against button underside
    streamPath.push(
      `Q${fmt(originX)},${fmt(originY - 3)} ${fmt(leftPts[0][0])},${fmt(leftPts[0][1])}Z`,
    )
    parts.push(streamPath.join(' '))

    // Detached falling droplets alongside the stream
    const dropSpecs = [
      { phaseOffset: 0.04, xOff: -12, speed: 1.18, rx: 4.5, ry: 7.2 },
      { phaseOffset: 0.11, xOff: 14, speed: 1.06, rx: 3.8, ry: 6.4 },
      { phaseOffset: 0.19, xOff: -9, speed: 1.24, rx: 3.4, ry: 5.8 },
      { phaseOffset: 0.28, xOff: 11, speed: 1.12, rx: 4.1, ry: 6.8 },
    ]
    for (const drop of dropSpecs) {
      const localT = (p - drop.phaseOffset) * drop.speed
      if (localT <= 0 || localT > 0.38) continue
      const u = clamp(localT / 0.24, 0, 1)
      const dy = originY + fallDist * easeInQuad(u)
      if (dy >= surfaceAtOrigin - 4) continue
      const dx = originX + drop.xOff * (0.4 + 0.8 * u) + Math.sin(u * 6 - time) * 3
      const scale = Math.sin(u * Math.PI) * 0.35 + 0.65
      parts.push(teardropSubpath(dx, dy, drop.rx * scale * streamFade, drop.ry * scale * streamFade))
    }
  }

  // --- 2. Impact splash droplets & crown jets ---
  if (p >= 0.21 && p <= 0.56) {
    const splashDt = p - 0.22
    if (splashDt > 0) {
      const splashGravity = clamp(height * 2.1, 1200, 2400)
      const splashDrops = [
        { vx: -260, vy: 520, r: 7.5, delay: 0.0 },
        { vx: 250, vy: 540, r: 7.8, delay: 0.0 },
        { vx: -420, vy: 410, r: 5.8, delay: 0.01 },
        { vx: 410, vy: 430, r: 6.0, delay: 0.01 },
        { vx: -150, vy: 620, r: 6.4, delay: 0.005 },
        { vx: 165, vy: 600, r: 6.2, delay: 0.005 },
        { vx: -560, vy: 320, r: 4.5, delay: 0.02 },
        { vx: 540, vy: 340, r: 4.6, delay: 0.02 },
        { vx: -310, vy: 470, r: 4.2, delay: 0.03 },
        { vx: 320, vy: 460, r: 4.4, delay: 0.03 },
      ]
      const widthScale = clamp(width / 960, 0.52, 1.25)

      for (const d of splashDrops) {
        const dt = splashDt - d.delay
        if (dt <= 0 || dt > 0.32) continue
        const x = originX + d.vx * widthScale * dt
        const y = height - d.vy * dt + 0.5 * splashGravity * dt * dt
        if (y > height + 10 || x < -20 || x > width + 20) continue
        const life = 1 - dt / 0.32
        const rx = d.r * (0.45 + 0.55 * life)
        const ry = rx * (1 + Math.min(0.65, Math.abs(d.vy - splashGravity * dt) / 900))
        parts.push(ellipseSubpath(x, y, rx, ry))
      }

      // Two curved splash crown lobes fanning left & right right on impact
      const crownLife = smoothstep(0.215, 0.255, p) * (1 - smoothstep(0.31, 0.42, p))
      if (crownLife > 0.02) {
        const spread = (32 + splashDt * 420) * widthScale
        const peakH = (26 + splashDt * 180) * crownLife
        const baseL = Math.max(0, originX - spread)
        const baseR = Math.min(width, originX + spread)
        parts.push(
          [
            `M${fmt(baseL)},${fmt(height + 6)}`,
            `Q${fmt(originX - spread * 0.65)},${fmt(height - peakH)} ${fmt(originX - spread * 0.3)},${fmt(height - peakH * 0.55)}`,
            `Q${fmt(originX)},${fmt(height - peakH * 0.2)} ${fmt(originX + spread * 0.3)},${fmt(height - peakH * 0.55)}`,
            `Q${fmt(originX + spread * 0.65)},${fmt(height - peakH)} ${fmt(baseR)},${fmt(height + 6)}Z`,
          ].join(' '),
        )
      }
    }
  }

  // --- 3 & 4. Accumulating pool & rising undulating wave surface ---
  if (poolT > 0) {
    const waveCols = 28
    const pts: Array<[number, number]> = []
    for (let i = 0; i <= waveCols; i++) {
      const x = (width * i) / waveCols
      const y = sampleWaveY(x)
      pts.push([x, y])
    }

    const waveStart = pts[0]
    const waveCmds: string[] = [`M${fmt(waveStart[0] - 2)},${fmt(waveStart[1])}`]
    const rimCmds: string[] = [`M${fmt(waveStart[0] - 2)},${fmt(waveStart[1])}`]

    for (let i = 0; i < pts.length - 1; i++) {
      const curr = pts[i]
      const next = pts[i + 1]
      const midX = (curr[0] + next[0]) * 0.5
      const midY = (curr[1] + next[1]) * 0.5
      const seg = `Q${fmt(curr[0])},${fmt(curr[1])} ${fmt(midX)},${fmt(midY)}`
      waveCmds.push(seg)
      rimCmds.push(seg)
    }
    const last = pts[pts.length - 1]
    waveCmds.push(`L${fmt(last[0] + 2)},${fmt(last[1])}`)
    rimCmds.push(`L${fmt(last[0] + 2)},${fmt(last[1])}`)

    waveCmds.push(`L${fmt(width + 2)},${fmt(height + 12)}`)
    waveCmds.push(`L-2,${fmt(height + 12)}Z`)

    parts.push(waveCmds.join(' '))
    if (calmTail > 0.04) {
      rimPathD = rimCmds.join(' ')
    }
  }

  return {
    clipPathD: parts.join(' '),
    rimPathD,
    phase,
    fillRatio,
    waveEnergy,
  }
}
