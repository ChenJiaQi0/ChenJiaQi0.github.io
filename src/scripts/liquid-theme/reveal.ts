import { buildLiquidGeometry } from './geometry.ts'
import type { LiquidFrameState, LiquidOrigin, LiquidRevealOptions, ThemeMode } from './types'

const SVG_NS = 'http://www.w3.org/2000/svg'
const DEFAULT_DURATION_MS = 1350

let instanceCounter = 0

export function supportsSvgClipPath(): boolean {
  if (typeof window === 'undefined' || typeof SVGElement === 'undefined') return false
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return true
  return (
    CSS.supports('clip-path', 'url(#liquid-test)') ||
    CSS.supports('-webkit-clip-path', 'url(#liquid-test)')
  )
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

interface ScrollSyncEntry {
  source: HTMLElement
  clone: HTMLElement
  scrollTop: number
  scrollLeft: number
}

interface ActiveRun {
  fromTheme: ThemeMode
  toTheme: ThemeMode
  rafId: number
  startTime: number
  durationMs: number
  origin: LiquidOrigin
  width: number
  height: number
  seed: number
  layerEl: HTMLDivElement
  scrollHostEl: HTMLDivElement
  svgEl: SVGSVGElement
  clipPathEl: SVGPathElement
  rimPathEl: SVGPathElement
  cleanupListeners: () => void
}

function sanitizeClonedSubtree(
  sourceRoot: HTMLElement,
  cloneRoot: HTMLElement,
  targetTheme: ThemeMode,
  captureCanvas?: LiquidRevealOptions['captureCanvas'],
): ScrollSyncEntry[] {
  const scrollEntries: ScrollSyncEntry[] = []

  // Remove script/template/overlay tags from clone before walking pairs
  const sourceChildren = Array.from(sourceRoot.children).filter(
    el =>
      el.tagName !== 'SCRIPT' &&
      el.tagName !== 'TEMPLATE' &&
      !el.hasAttribute('data-liquid-reveal-internal'),
  )
  const cloneChildren = Array.from(cloneRoot.children)

  // Pairwise walk between live elements and cloned elements so we can mirror
  // form values, scroll offsets, and canvas bitmaps without touching live DOM.
  const walkPair = (src: Element, dst: Element) => {
    if (dst instanceof HTMLElement) {
      if (dst.hasAttribute('id')) dst.removeAttribute('id')
      if (dst.hasAttribute('aria-labelledby')) dst.removeAttribute('aria-labelledby')
      if (dst.hasAttribute('aria-controls')) dst.removeAttribute('aria-controls')
      if (dst.hasAttribute('for')) dst.removeAttribute('for')

      // Strip inline event attributes if any exist
      for (const attr of Array.from(dst.attributes)) {
        if (attr.name.toLowerCase().startsWith('on')) {
          dst.removeAttribute(attr.name)
        }
      }

      // Prevent any cloned element from ever receiving keyboard focus
      if (
        dst.tabIndex >= 0 ||
        dst.matches('a, button, input, select, textarea, summary, [tabindex]')
      ) {
        dst.setAttribute('tabindex', '-1')
      }

      // Mirror live form values & states into visual snapshot
      if (src instanceof HTMLInputElement && dst instanceof HTMLInputElement) {
        dst.value = src.value
        dst.checked = src.checked
        dst.disabled = true
      } else if (src instanceof HTMLTextAreaElement && dst instanceof HTMLTextAreaElement) {
        dst.value = src.value
        dst.disabled = true
      } else if (src instanceof HTMLSelectElement && dst instanceof HTMLSelectElement) {
        dst.selectedIndex = src.selectedIndex
        dst.disabled = true
      }

      // Record scrollable descendants so we can sync scrollTop/scrollLeft after mount
      if (src instanceof HTMLElement && (src.scrollTop > 0 || src.scrollLeft > 0)) {
        scrollEntries.push({
          source: src,
          clone: dst,
          scrollTop: src.scrollTop,
          scrollLeft: src.scrollLeft,
        })
      }
    }

    // Canvas snapshot: custom hook first (e.g. WebGL target-theme frame), else 2D bitmap copy
    if (src instanceof HTMLCanvasElement && dst instanceof HTMLCanvasElement) {
      dst.width = src.width
      dst.height = src.height
      let handled = false
      if (captureCanvas) {
        try {
          handled = captureCanvas(src, dst, targetTheme)
        } catch {
          handled = false
        }
      }
      if (!handled && src.width > 0 && src.height > 0) {
        try {
          const ctx = dst.getContext('2d')
          if (ctx) ctx.drawImage(src, 0, 0)
        } catch {
          // Cross-origin or non-2D/unpreserved WebGL canvas cannot be copied directly
        }
      }
    }

    // Recurse over element children (skipping scripts/templates removed from clone)
    const srcKids = Array.from(src.children).filter(
      el => el.tagName !== 'SCRIPT' && el.tagName !== 'TEMPLATE',
    )
    const dstKids = Array.from(dst.children)
    const len = Math.min(srcKids.length, dstKids.length)
    for (let i = 0; i < len; i++) {
      walkPair(srcKids[i], dstKids[i])
    }
  }

  const count = Math.min(sourceChildren.length, cloneChildren.length)
  for (let i = 0; i < count; i++) {
    walkPair(sourceChildren[i], cloneChildren[i])
  }

  return scrollEntries
}

function cloneBodySnapshot(
  targetTheme: ThemeMode,
  captureCanvas?: LiquidRevealOptions['captureCanvas'],
  prepareClone?: LiquidRevealOptions['prepareClone'],
): { fragment: DocumentFragment; scrollEntries: ScrollSyncEntry[] } {
  const tempHost = document.createElement('div')
  const liveChildren = Array.from(document.body.children).filter(
    el =>
      el.tagName !== 'SCRIPT' &&
      el.tagName !== 'TEMPLATE' &&
      !el.hasAttribute('data-liquid-reveal-internal'),
  )

  for (const child of liveChildren) {
    const cloned = child.cloneNode(true)
    if (cloned instanceof Element) {
      // Remove any nested <script> / <template> inside cloned subtrees
      for (const node of Array.from(cloned.querySelectorAll('script, template'))) {
        node.remove()
      }
    }
    tempHost.appendChild(cloned)
  }

  const scrollEntries = sanitizeClonedSubtree(document.body, tempHost, targetTheme, captureCanvas)
  prepareClone?.(tempHost, targetTheme)

  const fragment = document.createDocumentFragment()
  while (tempHost.firstChild) {
    fragment.appendChild(tempHost.firstChild)
  }
  return { fragment, scrollEntries }
}

export class LiquidThemeController {
  private activeRun: ActiveRun | null = null
  private destroyed = false
  private readonly clipId: string

  private readonly options: LiquidRevealOptions

  constructor(options: LiquidRevealOptions) {
    this.options = options
    instanceCounter += 1
    this.clipId = `liquid-theme-clip-${instanceCounter}`
  }

  get isAnimating(): boolean {
    return this.activeRun !== null
  }

  toggle(triggerEl?: HTMLElement | null): void {
    const baseTheme = this.activeRun ? this.activeRun.toTheme : this.options.getTheme()
    const nextTheme: ThemeMode = baseTheme === 'dark' ? 'light' : 'dark'
    this.transitionTo(nextTheme, triggerEl)
  }

  transitionTo(targetTheme: ThemeMode, triggerEl?: HTMLElement | null): void {
    if (this.destroyed) return

    const currentTheme = this.options.getTheme()

    // If an animation is currently running, interrupt it cleanly (no completion chime)
    if (this.activeRun) {
      this.interrupt()
      // If user clicked rapidly back to the already-active underlying theme, we're done
      if (targetTheme === currentTheme) {
        return
      }
    } else if (targetTheme === currentTheme) {
      return
    }

    // Unlock audio strictly within the user gesture stack
    this.options.sound?.unlock()

    // Respect prefers-reduced-motion or lack of SVG clip-path support
    if (prefersReducedMotion() || !supportsSvgClipPath()) {
      this.commitTheme(targetTheme)
      this.options.sound?.playReducedFeedback(targetTheme)
      return
    }

    // Measure viewport & origin ONCE before rAF loop
    const width = Math.max(1, document.documentElement.clientWidth || window.innerWidth)
    const height = Math.max(1, document.documentElement.clientHeight || window.innerHeight)
    const origin = this.computeOrigin(triggerEl, width, height)
    const durationMs = Math.max(300, this.options.durationMs ?? DEFAULT_DURATION_MS)

    // Create SVG clipPath + subtle surface rim overlay
    const svgEl = document.createElementNS(SVG_NS, 'svg')
    svgEl.setAttribute('data-liquid-reveal-internal', 'svg')
    svgEl.setAttribute('aria-hidden', 'true')
    svgEl.setAttribute('focusable', 'false')
    svgEl.setAttribute('width', String(width))
    svgEl.setAttribute('height', String(height))
    svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`)
    svgEl.classList.add('liquid-reveal-svg')

    const defs = document.createElementNS(SVG_NS, 'defs')
    const clipPath = document.createElementNS(SVG_NS, 'clipPath')
    clipPath.setAttribute('id', this.clipId)
    clipPath.setAttribute('clipPathUnits', 'userSpaceOnUse')

    const clipPathEl = document.createElementNS(SVG_NS, 'path')
    clipPathEl.setAttribute('d', 'M0,0Z')
    clipPath.appendChild(clipPathEl)
    defs.appendChild(clipPath)
    svgEl.appendChild(defs)

    const rimPathEl = document.createElementNS(SVG_NS, 'path')
    rimPathEl.setAttribute('class', `liquid-reveal-rim is-${targetTheme}`)
    rimPathEl.setAttribute('d', '')
    svgEl.appendChild(rimPathEl)

    // Create dual-layer reveal host styled with targetTheme
    const layerEl = document.createElement('div')
    layerEl.setAttribute('data-liquid-reveal-internal', 'layer')
    layerEl.setAttribute('data-theme', targetTheme)
    layerEl.setAttribute('aria-hidden', 'true')
    layerEl.inert = true
    layerEl.className = 'liquid-reveal-layer'
    layerEl.style.width = `${width}px`
    layerEl.style.height = `${height}px`
    layerEl.style.clipPath = `url(#${this.clipId})`
    ;(layerEl.style as CSSStyleDeclaration & { webkitClipPath?: string }).webkitClipPath = `url(#${this.clipId})`

    // Inner scroll host matches documentElement scroll & width so sticky + fixed align 1:1
    const scrollHostEl = document.createElement('div')
    scrollHostEl.className = 'liquid-reveal-scroll'
    const { fragment, scrollEntries } = cloneBodySnapshot(
      targetTheme,
      this.options.captureCanvas,
      this.options.prepareClone,
    )
    scrollHostEl.appendChild(fragment)
    layerEl.appendChild(scrollHostEl)

    document.body.appendChild(layerEl)
    document.body.appendChild(svgEl)

    // Align outer page scroll & all inner scrolled containers immediately after mount
    scrollHostEl.scrollTop = window.scrollY
    scrollHostEl.scrollLeft = window.scrollX
    for (const entry of scrollEntries) {
      entry.clone.scrollTop = entry.scrollTop
      entry.clone.scrollLeft = entry.scrollLeft
    }

    const onScroll = () => {
      scrollHostEl.scrollTop = window.scrollY
      scrollHostEl.scrollLeft = window.scrollX
    }

    const onVisibilityChange = () => {
      if (document.hidden && this.activeRun) {
        this.finishImmediately(targetTheme, true)
      }
    }

    const onResize = () => {
      if (!this.activeRun) return
      const nextW = Math.max(1, document.documentElement.clientWidth || window.innerWidth)
      const nextH = Math.max(1, document.documentElement.clientHeight || window.innerHeight)
      // If viewport width changed significantly (orientation or window resize), settle cleanly
      if (Math.abs(nextW - this.activeRun.width) > 24 || Math.abs(nextH - this.activeRun.height) > 60) {
        this.finishImmediately(targetTheme, true)
        return
      }
      this.activeRun.width = nextW
      this.activeRun.height = nextH
      layerEl.style.width = `${nextW}px`
      layerEl.style.height = `${nextH}px`
      svgEl.setAttribute('width', String(nextW))
      svgEl.setAttribute('height', String(nextH))
      svgEl.setAttribute('viewBox', `0 0 ${nextW} ${nextH}`)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize, { passive: true })
    document.addEventListener('visibilitychange', onVisibilityChange)

    const cleanupListeners = () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }

    const run: ActiveRun = {
      fromTheme: currentTheme,
      toTheme: targetTheme,
      rafId: 0,
      startTime: performance.now(),
      durationMs,
      origin,
      width,
      height,
      seed: Math.random() * 6.28,
      layerEl,
      scrollHostEl,
      svgEl,
      clipPathEl,
      rimPathEl,
      cleanupListeners,
    }
    this.activeRun = run
    document.dispatchEvent(new Event('tideline-theme-transition-start'))

    this.options.sound?.beginTransition(currentTheme, targetTheme)

    const step = (now: number) => {
      if (this.activeRun !== run || this.destroyed) return

      const progress = Math.min(1, Math.max(0, (now - run.startTime) / run.durationMs))
      const geom = buildLiquidGeometry({
        progress,
        originX: run.origin.x,
        originY: run.origin.y,
        width: run.width,
        height: run.height,
        seed: run.seed,
      })

      // Only mutate SVG path attributes per frame — zero layout reads, zero DOM rebuilds
      run.clipPathEl.setAttribute('d', geom.clipPathD)
      run.rimPathEl.setAttribute('d', geom.rimPathD)

      const frameState: LiquidFrameState = {
        progress,
        phase: geom.phase,
        fillRatio: geom.fillRatio,
        waveEnergy: geom.waveEnergy,
        originX: run.origin.x,
        originY: run.origin.y,
        viewportWidth: run.width,
        viewportHeight: run.height,
        fromTheme: run.fromTheme,
        toTheme: run.toTheme,
      }
      this.options.sound?.onFrame(frameState)

      if (progress >= 1) {
        this.completeRun(run)
        return
      }

      run.rafId = requestAnimationFrame(step)
    }

    run.rafId = requestAnimationFrame(step)
  }

  private computeOrigin(triggerEl: HTMLElement | null | undefined, width: number, height: number): LiquidOrigin {
    if (triggerEl && triggerEl.isConnected) {
      const rect = triggerEl.getBoundingClientRect()
      if (rect.width > 0 || rect.height > 0) {
        return {
          x: Math.min(width - 24, Math.max(24, rect.left + rect.width / 2)),
          y: Math.min(height * 0.85, Math.max(0, rect.bottom - 2)),
        }
      }
    }
    return { x: width - 64, y: 56 }
  }

  private commitTheme(theme: ThemeMode): void {
    this.options.applyTheme(theme)
    this.options.onThemeChange?.(theme)
  }

  private teardownRun(run: ActiveRun): void {
    cancelAnimationFrame(run.rafId)
    run.cleanupListeners()
    run.layerEl.remove()
    run.svgEl.remove()
    if (this.activeRun === run) {
      this.activeRun = null
      document.dispatchEvent(new Event('tideline-theme-transition-end'))
    }
  }

  private completeRun(run: ActiveRun): void {
    // Commit underlying theme first, then remove the overlay on the next frame
    // after the browser has painted the updated DOM & WebGL frame to avoid flashes.
    this.commitTheme(run.toTheme)
    run.rafId = requestAnimationFrame(() => {
      if (this.activeRun !== run) return
      this.teardownRun(run)
      this.options.sound?.completeTransition(run.toTheme)
    })
  }

  private finishImmediately(targetTheme: ThemeMode, interrupted: boolean): void {
    const run = this.activeRun
    if (run) {
      this.teardownRun(run)
    }
    if (interrupted) {
      this.options.sound?.interruptTransition()
    }
    this.commitTheme(targetTheme)
  }

  interrupt(): void {
    const run = this.activeRun
    if (!run) return
    this.teardownRun(run)
    this.options.sound?.interruptTransition()
  }

  destroy(): void {
    this.destroyed = true
    this.interrupt()
  }
}
