import type {
  LiquidFrameState,
  LiquidPhase,
  LiquidSoundAdapter,
  LiquidSoundPreferences,
  ThemeMode,
} from './types'

const STORAGE_ENABLED_KEY = 'tideline-liquid-sound-enabled'
const STORAGE_VOLUME_KEY = 'tideline-liquid-sound-volume'

const DEFAULT_PREFS: LiquidSoundPreferences = {
  enabled: false,
  volume: 0.45,
}

interface SoundProfile {
  pourFreqStart: number
  pourFreqEnd: number
  pourNoiseHz: number
  splashNoiseHz: number
  splashBubbleHz: [number, number]
  flowBaseHz: number
  flowTopHz: number
  flowLowpassHz: number
  completeNotes: [number, number]
}

const DARK_PROFILE: SoundProfile = {
  // Light -> Dark: deeper, calmer coastal night tone
  pourFreqStart: 360,
  pourFreqEnd: 215,
  pourNoiseHz: 520,
  splashNoiseHz: 780,
  splashBubbleHz: [290, 410],
  flowBaseHz: 320,
  flowTopHz: 620,
  flowLowpassHz: 1150,
  completeNotes: [261.63, 392.0],
}

const LIGHT_PROFILE: SoundProfile = {
  // Dark -> Light: clearer, brighter morning tide tone
  pourFreqStart: 520,
  pourFreqEnd: 760,
  pourNoiseHz: 940,
  splashNoiseHz: 1280,
  splashBubbleHz: [540, 740],
  flowBaseHz: 560,
  flowTopHz: 1080,
  flowLowpassHz: 1950,
  completeNotes: [440.0, 659.25],
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

interface ActiveFlowBed {
  source: AudioBufferSourceNode
  bandpass: BiquadFilterNode
  lowpass: BiquadFilterNode
  gain: GainNode
}

export class WebAudioLiquidSound implements LiquidSoundAdapter {
  private ctx: AudioContext | null = null
  private noiseBuffer: AudioBuffer | null = null
  private prefs: LiquidSoundPreferences
  private activeNodes = new Set<AudioNode>()
  private activeStoppers = new Set<() => void>()
  private flowBed: ActiveFlowBed | null = null
  private triggeredPhases = new Set<LiquidPhase>()
  private activeTarget: ThemeMode | null = null
  private sessionId = 0

  private readonly storagePrefix: string

  constructor(storagePrefix = '') {
    this.storagePrefix = storagePrefix
    this.prefs = this.loadPreferences()
  }

  private get enabledKey(): string {
    return this.storagePrefix ? `${this.storagePrefix}:sound-enabled` : STORAGE_ENABLED_KEY
  }

  private get volumeKey(): string {
    return this.storagePrefix ? `${this.storagePrefix}:sound-volume` : STORAGE_VOLUME_KEY
  }

  private loadPreferences(): LiquidSoundPreferences {
    try {
      if (typeof localStorage === 'undefined') return { ...DEFAULT_PREFS }
      const rawEnabled = localStorage.getItem(this.enabledKey)
      const rawVolume = localStorage.getItem(this.volumeKey)
      const enabled = rawEnabled === 'true'
      const parsedVol = rawVolume === null ? DEFAULT_PREFS.volume : Number(rawVolume)
      const volume = Number.isFinite(parsedVol) ? clamp(parsedVol, 0, 1) : DEFAULT_PREFS.volume
      return { enabled, volume }
    } catch {
      return { ...DEFAULT_PREFS }
    }
  }

  private savePreferences(): void {
    try {
      if (typeof localStorage === 'undefined') return
      localStorage.setItem(this.enabledKey, String(this.prefs.enabled))
      localStorage.setItem(this.volumeKey, String(Number(this.prefs.volume.toFixed(2))))
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  getPreferences(): LiquidSoundPreferences {
    return { ...this.prefs }
  }

  setEnabled(enabled: boolean): void {
    this.prefs.enabled = Boolean(enabled)
    this.savePreferences()
    if (!this.prefs.enabled) {
      this.stopAll(true)
    }
  }

  setVolume(volume: number): void {
    this.prefs.volume = clamp(Number.isFinite(volume) ? volume : DEFAULT_PREFS.volume, 0, 1)
    this.savePreferences()
    if (this.prefs.volume <= 0.001) {
      this.stopAll(true)
      return
    }
    if (this.flowBed && this.ctx) {
      const now = this.ctx.currentTime
      try {
        this.flowBed.gain.gain.setTargetAtTime(0.085 * this.prefs.volume, now, 0.04)
      } catch {
        // Ignore
      }
    }
  }

  private isAudible(): boolean {
    return this.prefs.enabled && this.prefs.volume > 0.001
  }

  /**
   * Must be called inside a user gesture handler. Safely creates or resumes AudioContext.
   */
  unlock(): boolean {
    try {
      const AudioCtx =
        typeof window !== 'undefined'
          ? (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
          : undefined
      if (!AudioCtx) return false
      if (!this.ctx) {
        this.ctx = new AudioCtx()
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {})
      }
      if (!this.noiseBuffer && this.ctx) {
        this.noiseBuffer = this.createPinkNoiseBuffer(this.ctx)
      }
      return this.ctx.state !== 'closed'
    } catch {
      return false
    }
  }

  private createPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const durationSec = 2.4
    const length = Math.floor(ctx.sampleRate * durationSec)
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    // Paul Kellet pink-noise approximation for warm, organic water texture
    let b0 = 0
    let b1 = 0
    let b2 = 0
    let b3 = 0
    let b4 = 0
    let b5 = 0
    let b6 = 0
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1
      b0 = 0.99886 * b0 + white * 0.0555179
      b1 = 0.99332 * b1 + white * 0.0750759
      b2 = 0.969 * b2 + white * 0.153852
      b3 = 0.8665 * b3 + white * 0.3104856
      b4 = 0.55 * b4 + white * 0.5329522
      b5 = -0.7616 * b5 - white * 0.016898
      const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11
      b6 = white * 0.115926
      data[i] = clamp(sample, -1, 1)
    }
    return buffer
  }

  private profileFor(toTheme: ThemeMode): SoundProfile {
    return toTheme === 'dark' ? DARK_PROFILE : LIGHT_PROFILE
  }

  private trackNode<T extends AudioNode>(node: T): T {
    this.activeNodes.add(node)
    return node
  }

  private trackSource(source: AudioScheduledSourceNode): void {
    const stopper = () => {
      try {
        source.stop()
      } catch {
        // Already stopped
      }
      try {
        source.disconnect()
      } catch {
        // Already disconnected
      }
    }
    this.activeStoppers.add(stopper)
    source.onended = () => {
      this.activeStoppers.delete(stopper)
      this.activeNodes.delete(source)
      try {
        source.disconnect()
      } catch {
        // Ignore
      }
    }
  }

  beginTransition(_fromTheme: ThemeMode, toTheme: ThemeMode): void {
    this.stopAll(true)
    this.sessionId += 1
    this.triggeredPhases.clear()
    this.activeTarget = toTheme
    if (!this.isAudible()) return
    this.unlock()
  }

  onFrame(frame: LiquidFrameState): void {
    if (!this.isAudible() || !this.ctx || !this.noiseBuffer) return
    if (this.activeTarget !== frame.toTheme) return

    const profile = this.profileFor(frame.toTheme)

    // Phase 1: Pour onset (once)
    if (frame.phase === 'pouring' && !this.triggeredPhases.has('pouring')) {
      this.triggeredPhases.add('pouring')
      this.triggerPourOnset(profile)
    }

    // Phase 2: Impact splash (once)
    if (
      (frame.phase === 'splash' || frame.phase === 'pooling' || frame.phase === 'rising') &&
      !this.triggeredPhases.has('splash') &&
      frame.progress >= 0.22
    ) {
      this.triggeredPhases.add('splash')
      this.triggerSplash(profile)
    }

    // Phase 3 & 4: Continuous rising water flow bed modulated by real progress
    if (frame.progress >= 0.25 && frame.progress < 0.96) {
      if (!this.flowBed && !this.triggeredPhases.has('pooling')) {
        this.triggeredPhases.add('pooling')
        this.startFlowBed(profile)
      }
      if (this.flowBed) {
        this.modulateFlowBed(profile, frame)
      }
    } else if (frame.progress >= 0.96 && this.flowBed) {
      this.stopFlowBed(false)
    }
  }

  completeTransition(toTheme: ThemeMode): void {
    const hadSession = this.activeTarget === toTheme
    this.stopFlowBed(false)
    this.activeTarget = null
    if (!hadSession || !this.isAudible() || !this.ctx) return
    if (this.triggeredPhases.has('complete')) return
    this.triggeredPhases.add('complete')
    this.triggerComplete(this.profileFor(toTheme))
  }

  interruptTransition(): void {
    this.activeTarget = null
    this.triggeredPhases.clear()
    this.stopAll(true)
  }

  playReducedFeedback(toTheme: ThemeMode): void {
    this.stopAll(true)
    if (!this.isAudible()) return
    if (!this.unlock() || !this.ctx) return
    const profile = this.profileFor(toTheme)
    const ctx = this.ctx
    const now = ctx.currentTime
    const vol = this.prefs.volume

    try {
      const osc = this.trackNode(ctx.createOscillator())
      const gain = this.trackNode(ctx.createGain())
      osc.type = 'sine'
      osc.frequency.setValueAtTime(profile.pourFreqStart, now)
      osc.frequency.exponentialRampToValueAtTime(profile.completeNotes[0], now + 0.13)

      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.linearRampToValueAtTime(0.08 * vol, now + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16)

      osc.connect(gain)
      gain.connect(ctx.destination)
      this.trackSource(osc)
      osc.start(now)
      osc.stop(now + 0.18)
    } catch {
      // Ignore playback error
    }
  }

  /**
   * Short audition clip (~0.55s) so the user can preview dark/light sound profiles.
   */
  playPreview(toTheme: ThemeMode): void {
    this.stopAll(true)
    const previewVol = Math.max(this.prefs.volume, 0.35)
    if (!this.unlock() || !this.ctx || !this.noiseBuffer) return
    const profile = this.profileFor(toTheme)
    const prevEnabled = this.prefs.enabled
    const prevVol = this.prefs.volume
    this.prefs.enabled = true
    this.prefs.volume = previewVol
    try {
      this.triggerPourOnset(profile, 0)
      this.triggerSplash(profile, 0.14)
      this.triggerComplete(profile, 0.32)
    } finally {
      this.prefs.enabled = prevEnabled
      this.prefs.volume = prevVol
    }
  }

  private triggerPourOnset(profile: SoundProfile, offsetSec = 0): void {
    if (!this.ctx || !this.noiseBuffer) return
    const ctx = this.ctx
    const t0 = ctx.currentTime + offsetSec
    const vol = this.prefs.volume

    try {
      // Soft droplet glide
      const osc = this.trackNode(ctx.createOscillator())
      const oscGain = this.trackNode(ctx.createGain())
      osc.type = 'sine'
      osc.frequency.setValueAtTime(profile.pourFreqStart, t0)
      osc.frequency.exponentialRampToValueAtTime(profile.pourFreqEnd, t0 + 0.095)
      oscGain.gain.setValueAtTime(0.0001, t0)
      oscGain.gain.linearRampToValueAtTime(0.075 * vol, t0 + 0.012)
      oscGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.115)
      osc.connect(oscGain)
      oscGain.connect(ctx.destination)
      this.trackSource(osc)
      osc.start(t0)
      osc.stop(t0 + 0.125)

      // Gentle narrow pour whisper
      const src = this.trackNode(ctx.createBufferSource())
      src.buffer = this.noiseBuffer
      const filter = this.trackNode(ctx.createBiquadFilter())
      filter.type = 'bandpass'
      filter.frequency.setValueAtTime(profile.pourNoiseHz, t0)
      filter.Q.setValueAtTime(2.4, t0)
      const nGain = this.trackNode(ctx.createGain())
      nGain.gain.setValueAtTime(0.0001, t0)
      nGain.gain.linearRampToValueAtTime(0.055 * vol, t0 + 0.025)
      nGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18)

      src.connect(filter)
      filter.connect(nGain)
      nGain.connect(ctx.destination)
      this.trackSource(src)
      src.start(t0, Math.random() * 0.8, 0.2)
    } catch {
      // Ignore
    }
  }

  private triggerSplash(profile: SoundProfile, offsetSec = 0): void {
    if (!this.ctx || !this.noiseBuffer) return
    const ctx = this.ctx
    const t0 = ctx.currentTime + offsetSec
    const vol = this.prefs.volume

    try {
      // Soft water impact noise transient
      const src = this.trackNode(ctx.createBufferSource())
      src.buffer = this.noiseBuffer
      const bp = this.trackNode(ctx.createBiquadFilter())
      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(profile.splashNoiseHz * 1.15, t0)
      bp.frequency.exponentialRampToValueAtTime(profile.splashNoiseHz * 0.68, t0 + 0.2)
      bp.Q.setValueAtTime(1.35, t0)

      const lp = this.trackNode(ctx.createBiquadFilter())
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(profile.flowLowpassHz, t0)

      const gain = this.trackNode(ctx.createGain())
      gain.gain.setValueAtTime(0.0001, t0)
      gain.gain.linearRampToValueAtTime(0.115 * vol, t0 + 0.016)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24)

      src.connect(bp)
      bp.connect(lp)
      lp.connect(gain)
      gain.connect(ctx.destination)
      this.trackSource(src)
      src.start(t0, Math.random() * 0.9, 0.28)

      // Two subtle bubble pops
      profile.splashBubbleHz.forEach((hz, idx) => {
        const bStart = t0 + 0.018 + idx * 0.042
        const osc = this.trackNode(ctx.createOscillator())
        const g = this.trackNode(ctx.createGain())
        osc.type = 'sine'
        osc.frequency.setValueAtTime(hz * 0.84, bStart)
        osc.frequency.exponentialRampToValueAtTime(hz * 1.24, bStart + 0.055)
        g.gain.setValueAtTime(0.0001, bStart)
        g.gain.linearRampToValueAtTime(0.036 * vol, bStart + 0.01)
        g.gain.exponentialRampToValueAtTime(0.0001, bStart + 0.068)
        osc.connect(g)
        g.connect(ctx.destination)
        this.trackSource(osc)
        osc.start(bStart)
        osc.stop(bStart + 0.075)
      })
    } catch {
      // Ignore
    }
  }

  private startFlowBed(profile: SoundProfile): void {
    if (!this.ctx || !this.noiseBuffer) return
    const ctx = this.ctx
    const now = ctx.currentTime

    try {
      const source = this.trackNode(ctx.createBufferSource())
      source.buffer = this.noiseBuffer
      source.loop = true

      const bandpass = this.trackNode(ctx.createBiquadFilter())
      bandpass.type = 'bandpass'
      bandpass.frequency.setValueAtTime(profile.flowBaseHz, now)
      bandpass.Q.setValueAtTime(1.15, now)

      const lowpass = this.trackNode(ctx.createBiquadFilter())
      lowpass.type = 'lowpass'
      lowpass.frequency.setValueAtTime(profile.flowLowpassHz, now)

      const gain = this.trackNode(ctx.createGain())
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.linearRampToValueAtTime(0.085 * this.prefs.volume, now + 0.14)

      source.connect(bandpass)
      bandpass.connect(lowpass)
      lowpass.connect(gain)
      gain.connect(ctx.destination)

      this.trackSource(source)
      source.start(now, Math.random() * 0.5)
      this.flowBed = { source, bandpass, lowpass, gain }
    } catch {
      this.flowBed = null
    }
  }

  private modulateFlowBed(profile: SoundProfile, frame: LiquidFrameState): void {
    if (!this.flowBed || !this.ctx) return
    const now = this.ctx.currentTime
    // Filter pitch rises gently as the liquid fills the viewport
    const freq = profile.flowBaseHz + (profile.flowTopHz - profile.flowBaseHz) * frame.fillRatio
    const tailFade = frame.progress > 0.84 ? clamp((0.96 - frame.progress) / 0.12, 0, 1) : 1
    const targetGain = Math.max(0.0001, (0.048 + 0.042 * frame.waveEnergy) * this.prefs.volume * tailFade)
    try {
      this.flowBed.bandpass.frequency.setTargetAtTime(freq, now, 0.045)
      this.flowBed.gain.gain.setTargetAtTime(targetGain, now, 0.045)
    } catch {
      // Ignore
    }
  }

  private stopFlowBed(immediate: boolean): void {
    const bed = this.flowBed
    if (!bed) return
    this.flowBed = null
    const ctx = this.ctx
    try {
      if (ctx) {
        const now = ctx.currentTime
        const fadeSec = immediate ? 0.025 : 0.11
        bed.gain.gain.cancelScheduledValues(now)
        bed.gain.gain.setValueAtTime(Math.max(0.0001, bed.gain.gain.value), now)
        bed.gain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSec)
        bed.source.stop(now + fadeSec + 0.015)
      } else {
        bed.source.stop()
      }
    } catch {
      try {
        bed.source.stop()
      } catch {
        // Ignore
      }
    }
  }

  private triggerComplete(profile: SoundProfile, offsetSec = 0): void {
    if (!this.ctx) return
    const ctx = this.ctx
    const t0 = ctx.currentTime + offsetSec
    const vol = this.prefs.volume

    try {
      const lp = this.trackNode(ctx.createBiquadFilter())
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(profile.flowLowpassHz * 1.15, t0)
      lp.connect(ctx.destination)

      profile.completeNotes.forEach((freq, idx) => {
        const start = t0 + idx * 0.035
        const osc = this.trackNode(ctx.createOscillator())
        const g = this.trackNode(ctx.createGain())
        osc.type = 'sine'
        osc.frequency.setValueAtTime(freq, start)
        g.gain.setValueAtTime(0.0001, start)
        g.gain.linearRampToValueAtTime((idx === 0 ? 0.062 : 0.042) * vol, start + 0.018)
        g.gain.exponentialRampToValueAtTime(0.0001, start + 0.25)
        osc.connect(g)
        g.connect(lp)
        this.trackSource(osc)
        osc.start(start)
        osc.stop(start + 0.27)
      })
    } catch {
      // Ignore
    }
  }

  stopAll(immediate = true): void {
    this.stopFlowBed(immediate)
    for (const stop of Array.from(this.activeStoppers)) {
      stop()
    }
    this.activeStoppers.clear()
    for (const node of Array.from(this.activeNodes)) {
      try {
        node.disconnect()
      } catch {
        // Ignore
      }
    }
    this.activeNodes.clear()
  }

  dispose(): void {
    this.interruptTransition()
    if (this.ctx) {
      const ctx = this.ctx
      this.ctx = null
      this.noiseBuffer = null
      void ctx.close().catch(() => {})
    }
  }
}
