export type ThemeMode = 'light' | 'dark'

export type LiquidPhase =
  | 'idle'
  | 'pouring'
  | 'splash'
  | 'pooling'
  | 'rising'
  | 'complete'

export interface LiquidOrigin {
  x: number
  y: number
}

export interface LiquidFrameState {
  progress: number
  phase: LiquidPhase
  fillRatio: number
  waveEnergy: number
  originX: number
  originY: number
  viewportWidth: number
  viewportHeight: number
  fromTheme: ThemeMode
  toTheme: ThemeMode
}

export interface LiquidSoundPreferences {
  enabled: boolean
  volume: number
}

export interface LiquidSoundAdapter {
  getPreferences(): LiquidSoundPreferences
  setEnabled(enabled: boolean): void
  setVolume(volume: number): void
  unlock(): boolean
  beginTransition(fromTheme: ThemeMode, toTheme: ThemeMode): void
  onFrame(frame: LiquidFrameState): void
  completeTransition(toTheme: ThemeMode): void
  interruptTransition(): void
  playReducedFeedback(toTheme: ThemeMode): void
  playPreview(toTheme: ThemeMode): void
  dispose(): void
}

export interface LiquidCanvasSnapshot {
  source: HTMLCanvasElement
  drawTo(target: HTMLCanvasElement, targetTheme: ThemeMode): boolean
}

export interface LiquidRevealOptions {
  durationMs?: number
  sound?: LiquidSoundAdapter | null
  getTheme: () => ThemeMode
  applyTheme: (theme: ThemeMode) => void
  onThemeChange?: (theme: ThemeMode) => void
  prepareClone?: (cloneRoot: HTMLElement, targetTheme: ThemeMode) => void
  captureCanvas?: (
    sourceCanvas: HTMLCanvasElement,
    cloneCanvas: HTMLCanvasElement,
    targetTheme: ThemeMode,
  ) => boolean
}
