import { LiquidThemeController } from './reveal'
import { WebAudioLiquidSound } from './sound'
import type { ThemeMode } from './types'

export const THEME_STORAGE_KEY = 'tideline-theme'

type CanvasCapturer = (
  sourceCanvas: HTMLCanvasElement,
  cloneCanvas: HTMLCanvasElement,
  targetTheme: ThemeMode,
) => boolean

let customCanvasCapturer: CanvasCapturer | null = null

export function registerRoomCanvasCapturer(capturer: CanvasCapturer | null): void {
  customCanvasCapturer = capturer
}

export function getDocumentTheme(): ThemeMode {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

export function syncThemeElements(root: ParentNode, theme: ThemeMode): void {
  const isDark = theme === 'dark'
  for (const room of root.querySelectorAll<HTMLElement>('.room')) {
    room.classList.toggle('is-night', isDark)
  }
  for (const btn of root.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]')) {
    btn.setAttribute('aria-pressed', String(isDark))
    btn.setAttribute('aria-label', isDark ? '切换到浅色模式' : '切换到深色模式')
    const icon = btn.querySelector<HTMLElement>('[data-theme-icon]')
    const label = btn.querySelector<HTMLElement>('[data-theme-label]')
    if (icon) icon.textContent = isDark ? '☾' : '☼'
    if (label) label.textContent = isDark ? '夜晚' : '白天'
  }
}

export function applyDocumentTheme(theme: ThemeMode, persist = true): void {
  document.documentElement.dataset.theme = theme
  syncThemeElements(document, theme)
  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // Ignore storage failures in private mode
    }
  }
  document.dispatchEvent(new CustomEvent<ThemeMode>('tideline-theme-change', { detail: theme }))
}

export function mountSiteTheme(): () => void {
  const sound = new WebAudioLiquidSound('tideline')
  const controller = new LiquidThemeController({
    durationMs: 1350,
    sound,
    getTheme: getDocumentTheme,
    applyTheme: theme => applyDocumentTheme(theme, true),
    prepareClone: (cloneRoot, targetTheme) => {
      syncThemeElements(cloneRoot, targetTheme)
      // Keep any open sound popover hidden inside the reveal clone to avoid visual clutter
      for (const pop of cloneRoot.querySelectorAll<HTMLElement>('[data-sound-popover]')) {
        pop.hidden = true
      }
    },
    captureCanvas: (source, clone, targetTheme) => {
      if (customCanvasCapturer) {
        return customCanvasCapturer(source, clone, targetTheme)
      }
      return false
    },
  })

  // Ensure initial DOM state matches <html data-theme>
  syncThemeElements(document, getDocumentTheme())

  const themeToggle = document.querySelector<HTMLButtonElement>('[data-theme-toggle]')
  const soundTrigger = document.querySelector<HTMLButtonElement>('[data-sound-popover-toggle]')
  const soundPopover = document.querySelector<HTMLElement>('[data-sound-popover]')
  const soundCheckbox = document.querySelector<HTMLInputElement>('[data-sound-enabled]')
  const soundVolume = document.querySelector<HTMLInputElement>('[data-sound-volume]')
  const soundVolumeValue = document.querySelector<HTMLElement>('[data-sound-volume-value]')
  const soundStatusIcon = document.querySelector<HTMLElement>('[data-sound-icon]')
  const previewButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-sound-preview]'))

  const syncSoundUI = () => {
    const prefs = sound.getPreferences()
    const pct = Math.round(prefs.volume * 100)
    if (soundCheckbox) soundCheckbox.checked = prefs.enabled
    if (soundVolume) {
      soundVolume.value = String(pct)
      soundVolume.disabled = !prefs.enabled
    }
    if (soundVolumeValue) soundVolumeValue.textContent = `${pct}%`
    if (soundTrigger) {
      soundTrigger.classList.toggle('is-sound-on', prefs.enabled && prefs.volume > 0)
      soundTrigger.setAttribute('aria-label', prefs.enabled ? `液体音效已开启（音量 ${pct}%）` : '液体音效已关闭')
    }
    if (soundStatusIcon) {
      soundStatusIcon.textContent = prefs.enabled && prefs.volume > 0 ? '♫' : '♪'
    }
  }
  syncSoundUI()

  const setPopoverOpen = (open: boolean) => {
    if (!soundPopover || !soundTrigger) return
    soundPopover.hidden = !open
    soundTrigger.setAttribute('aria-expanded', String(open))
  }

  const onThemeClick = () => {
    controller.toggle(themeToggle)
  }

  const onSoundTriggerClick = (event: MouseEvent) => {
    event.stopPropagation()
    if (!soundPopover) return
    setPopoverOpen(soundPopover.hidden)
  }

  const onSoundCheckboxChange = () => {
    if (!soundCheckbox) return
    sound.setEnabled(soundCheckbox.checked)
    if (soundCheckbox.checked) {
      sound.unlock()
    }
    syncSoundUI()
  }

  const onSoundVolumeInput = () => {
    if (!soundVolume) return
    const nextVol = Number(soundVolume.value) / 100
    sound.setVolume(nextVol)
    syncSoundUI()
  }

  const previewHandlers: Array<{ el: HTMLButtonElement; fn: () => void }> = []
  for (const btn of previewButtons) {
    const target: ThemeMode = btn.dataset.soundPreview === 'dark' ? 'dark' : 'light'
    const fn = () => {
      sound.unlock()
      sound.playPreview(target)
    }
    btn.addEventListener('click', fn)
    previewHandlers.push({ el: btn, fn })
  }

  const onDocumentClick = (event: MouseEvent) => {
    if (!soundPopover || soundPopover.hidden) return
    const target = event.target as Node | null
    if (target && (soundPopover.contains(target) || soundTrigger?.contains(target))) return
    setPopoverOpen(false)
  }

  const onDocumentKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && soundPopover && !soundPopover.hidden) {
      event.stopPropagation()
      setPopoverOpen(false)
      soundTrigger?.focus()
    }
  }

  const onPageHide = () => {
    sound.stopAll(true)
    controller.interrupt()
  }

  themeToggle?.addEventListener('click', onThemeClick)
  soundTrigger?.addEventListener('click', onSoundTriggerClick)
  soundCheckbox?.addEventListener('change', onSoundCheckboxChange)
  soundVolume?.addEventListener('input', onSoundVolumeInput)
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown)
  window.addEventListener('pagehide', onPageHide)

  return () => {
    themeToggle?.removeEventListener('click', onThemeClick)
    soundTrigger?.removeEventListener('click', onSoundTriggerClick)
    soundCheckbox?.removeEventListener('change', onSoundCheckboxChange)
    soundVolume?.removeEventListener('input', onSoundVolumeInput)
    for (const { el, fn } of previewHandlers) {
      el.removeEventListener('click', fn)
    }
    document.removeEventListener('click', onDocumentClick)
    document.removeEventListener('keydown', onDocumentKeydown)
    window.removeEventListener('pagehide', onPageHide)
    controller.destroy()
    sound.dispose()
  }
}
