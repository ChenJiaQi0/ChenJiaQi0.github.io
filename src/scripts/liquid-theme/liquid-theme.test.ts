import test from 'node:test'
import assert from 'node:assert/strict'
import { buildLiquidGeometry, resolveLiquidPhase } from './geometry.ts'
import { LiquidThemeController } from './reveal.ts'
import { WebAudioLiquidSound } from './sound.ts'
import type { LiquidSoundAdapter, ThemeMode } from './types.ts'

test('resolveLiquidPhase transitions cleanly through all phases', () => {
  assert.equal(resolveLiquidPhase(0), 'idle')
  assert.equal(resolveLiquidPhase(0.08), 'pouring')
  assert.equal(resolveLiquidPhase(0.25), 'splash')
  assert.equal(resolveLiquidPhase(0.42), 'pooling')
  assert.equal(resolveLiquidPhase(0.75), 'rising')
  assert.equal(resolveLiquidPhase(1), 'complete')
})

test('buildLiquidGeometry generates valid finite SVG paths on desktop and mobile', () => {
  const viewports = [
    { width: 1440, height: 900, originX: 1320, originY: 58 },
    { width: 390, height: 844, originX: 310, originY: 54 },
  ]

  for (const vp of viewports) {
    let prevFill = 0
    for (const progress of [0.05, 0.18, 0.24, 0.35, 0.55, 0.8, 1]) {
      const frame = buildLiquidGeometry({ progress, ...vp, seed: 1.23 })
      assert.ok(frame.clipPathD.length > 8, `clipPathD should be non-empty at p=${progress}`)
      assert.ok(!frame.clipPathD.includes('NaN'), `clipPathD must not contain NaN at p=${progress}`)
      assert.ok(!frame.clipPathD.includes('Infinity'), `clipPathD must not contain Infinity at p=${progress}`)
      assert.ok(frame.fillRatio >= prevFill - 1e-6, `fillRatio should be monotonic at p=${progress}`)
      prevFill = frame.fillRatio
    }

    const done = buildLiquidGeometry({ progress: 1, ...vp, seed: 1.23 })
    assert.equal(done.phase, 'complete')
    assert.equal(done.fillRatio, 1)
    assert.equal(done.rimPathD, '')
    assert.match(done.clipPathD, /^M-4,-4H\d/)
  }
})

test('WebAudioLiquidSound defaults off, persists preferences, deduplicates phases, and cleans up on interrupt', () => {
  const store = new Map<string, string>()
  const mockStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, v),
  }

  let createdOscillators = 0
  let createdBufferSources = 0
  let stoppedSources = 0

  class MockAudioParam {
    value = 0.05
    setValueAtTime(v: number) { this.value = v }
    linearRampToValueAtTime(v: number) { this.value = v }
    exponentialRampToValueAtTime(v: number) { this.value = v }
    setTargetAtTime(v: number) { this.value = v }
    cancelScheduledValues() {}
  }

  class MockNode {
    connect() {}
    disconnect() {}
  }

  class MockOscillator extends MockNode {
    type = 'sine'
    frequency = new MockAudioParam()
    onended: (() => void) | null = null
    start() {}
    stop() { stoppedSources += 1 }
  }

  class MockBufferSource extends MockNode {
    buffer: unknown = null
    loop = false
    onended: (() => void) | null = null
    start() {}
    stop() { stoppedSources += 1 }
  }

  class MockAudioContext {
    state = 'running'
    sampleRate = 44100
    currentTime = 0
    destination = new MockNode()
    resume() { return Promise.resolve() }
    close() { this.state = 'closed'; return Promise.resolve() }
    createBuffer(_ch: number, len: number) {
      const data = new Float32Array(len)
      return { getChannelData: () => data }
    }
    createOscillator() {
      createdOscillators += 1
      return new MockOscillator()
    }
    createBufferSource() {
      createdBufferSources += 1
      return new MockBufferSource()
    }
    createGain() {
      return Object.assign(new MockNode(), { gain: new MockAudioParam() })
    }
    createBiquadFilter() {
      return Object.assign(new MockNode(), {
        type: 'bandpass',
        frequency: new MockAudioParam(),
        Q: new MockAudioParam(),
      })
    }
  }

  const prevLocalStorage = globalThis.localStorage
  const prevWindow = globalThis.window
  Object.defineProperty(globalThis, 'localStorage', { value: mockStorage, configurable: true })
  Object.defineProperty(globalThis, 'window', {
    value: { AudioContext: MockAudioContext },
    configurable: true,
  })

  try {
    const sound = new WebAudioLiquidSound('test-suite')
    // Default off
    assert.deepEqual(sound.getPreferences(), { enabled: false, volume: 0.45 })

    // Persist changes
    sound.setEnabled(true)
    sound.setVolume(0.7)
    const reloaded = new WebAudioLiquidSound('test-suite')
    assert.deepEqual(reloaded.getPreferences(), { enabled: true, volume: 0.7 })

    // Phase deduplication
    reloaded.beginTransition('light', 'dark')
    const baseFrame = {
      originX: 500,
      originY: 60,
      viewportWidth: 1200,
      viewportHeight: 800,
      fromTheme: 'light' as const,
      toTheme: 'dark' as const,
    }
    reloaded.onFrame({ ...baseFrame, progress: 0.08, phase: 'pouring', fillRatio: 0, waveEnergy: 0.2 })
    const oscAfterFirstPour = createdOscillators
    reloaded.onFrame({ ...baseFrame, progress: 0.12, phase: 'pouring', fillRatio: 0, waveEnergy: 0.2 })
    assert.equal(createdOscillators, oscAfterFirstPour, 'pouring phase should not retrigger')

    reloaded.onFrame({ ...baseFrame, progress: 0.26, phase: 'splash', fillRatio: 0.05, waveEnergy: 0.8 })
    const bufAfterSplash = createdBufferSources
    assert.ok(bufAfterSplash >= 2, 'splash + flow bed should start')

    // Interrupt stops active sources and suppresses completion chime
    const oscBeforeInterrupt = createdOscillators
    reloaded.interruptTransition()
    assert.ok(stoppedSources > 0, 'interrupt should stop active audio sources')
    reloaded.completeTransition('dark')
    assert.equal(createdOscillators, oscBeforeInterrupt, 'interrupted transition must not play completion chime')

    reloaded.dispose()
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { value: prevLocalStorage, configurable: true })
    Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true })
  }
})

test('WebAudioLiquidSound degrades safely when AudioContext is unavailable', () => {
  const prevWindow = globalThis.window
  Object.defineProperty(globalThis, 'window', { value: {}, configurable: true })
  try {
    const sound = new WebAudioLiquidSound('no-audio')
    sound.setEnabled(true)
    assert.equal(sound.unlock(), false)
    assert.doesNotThrow(() => {
      sound.beginTransition('light', 'dark')
      sound.onFrame({
        progress: 0.3,
        phase: 'splash',
        fillRatio: 0.1,
        waveEnergy: 0.5,
        originX: 100,
        originY: 40,
        viewportWidth: 800,
        viewportHeight: 600,
        fromTheme: 'light',
        toTheme: 'dark',
      })
      sound.completeTransition('dark')
      sound.playReducedFeedback('light')
      sound.playPreview('dark')
      sound.dispose()
    })
  } finally {
    Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true })
  }
})

test('LiquidThemeController falls back immediately on prefers-reduced-motion and plays reduced feedback', () => {
  const prevWindow = globalThis.window
  let currentTheme: ThemeMode = 'light'
  let reducedFeedbackTarget: ThemeMode | null = null
  let beganTransition = false

  const mockSound: LiquidSoundAdapter = {
    getPreferences: () => ({ enabled: true, volume: 0.5 }),
    setEnabled() {},
    setVolume() {},
    unlock: () => true,
    beginTransition() { beganTransition = true },
    onFrame() {},
    completeTransition() {},
    interruptTransition() {},
    playReducedFeedback(to) { reducedFeedbackTarget = to },
    playPreview() {},
    dispose() {},
  }

  Object.defineProperty(globalThis, 'window', {
    value: {
      matchMedia: (q: string) => ({ matches: q.includes('prefers-reduced-motion') }),
    },
    configurable: true,
  })

  try {
    const controller = new LiquidThemeController({
      sound: mockSound,
      getTheme: () => currentTheme,
      applyTheme: theme => { currentTheme = theme },
    })

    controller.toggle()
    assert.equal(currentTheme, 'dark', 'theme should commit immediately under reduced motion')
    assert.equal(controller.isAnimating, false, 'should not start rAF animation under reduced motion')
    assert.equal(beganTransition, false, 'should skip long water flow under reduced motion')
    assert.equal(reducedFeedbackTarget, 'dark', 'should play brief reduced feedback sound')
    controller.destroy()
  } finally {
    Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true })
  }
})

