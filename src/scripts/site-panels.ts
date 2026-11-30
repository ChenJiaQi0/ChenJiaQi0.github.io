export function mountSitePanels() {
  const panel = document.querySelector<HTMLDialogElement>('#site-panel')!
  const backdrop = document.querySelector<HTMLElement>('.panel-backdrop')!
  const body = panel.querySelector<HTMLElement>('.panel-body')!
  const fullscreenButton = panel.querySelector<HTMLButtonElement>('[data-panel-fullscreen]')!
  const backLinks = panel.querySelectorAll<HTMLAnchorElement>('.panel-detail-back')
  const main = document.querySelector('main')!
  const controls = document.querySelectorAll<HTMLButtonElement>('button[aria-controls="site-panel"]')
  const views = new Map(Array.from(panel.querySelectorAll<HTMLElement>('[data-panel-view]'), view => [view.dataset.panelView!, view]))
  let currentView: HTMLElement | undefined
  let returnFocus: HTMLElement | undefined
  let previousView: { view: HTMLElement, trigger: HTMLElement, scrollTop: number } | undefined

  function setFullscreen(fullscreen: boolean) {
    panel.classList.toggle('is-fullscreen', fullscreen)
    const label = fullscreen ? '退出全屏' : '全屏'
    fullscreenButton.setAttribute('aria-label', label)
    fullscreenButton.title = label
  }

  function toggleFullscreen() {
    const bodyTop = body.getBoundingClientRect().top
    const blocks = currentView?.querySelector('.markdown-content')?.children
    const anchor = body.scrollTop > 0 && blocks
      ? Array.from(blocks).find(block => block.getBoundingClientRect().bottom > bodyTop + 24)
      : undefined
    const before = anchor?.getBoundingClientRect()

    setFullscreen(!panel.classList.contains('is-fullscreen'))

    if (anchor && before) {
      const after = anchor.getBoundingClientRect()
      const previousOffset = before.top - bodyTop
      const readingOffset = previousOffset < 0 ? previousOffset * after.height / before.height : previousOffset
      body.scrollTop += after.top - body.getBoundingClientRect().top - readingOffset
    }
  }

  function updateControls(section?: string) {
    for (const control of controls) {
      control.setAttribute('aria-expanded', String(control.dataset.panelOpen === section))
    }
  }

  function openView(view: HTMLElement, trigger: HTMLElement) {
    if (!panel.contains(trigger)) returnFocus = trigger
    const restore = view === previousView?.view ? previousView : undefined
    previousView = panel.open && currentView && currentView !== view && trigger.hasAttribute('data-panel-remember')
      ? { view: currentView, trigger, scrollTop: body.scrollTop }
      : undefined
    if (currentView && currentView !== view) currentView.hidden = true
    view.hidden = false
    currentView = view
    for (const link of backLinks) {
      link.hidden = !view.matches('article') || link.dataset.panelOpen !== view.dataset.panelSection
    }

    const heading = view.querySelector('h1')!
    panel.setAttribute('aria-labelledby', heading.id)
    updateControls(view.dataset.panelSection)
    if (!panel.open) {
      setFullscreen(false)
      panel.inert = false
      panel.show()
      main.inert = true
      backdrop.hidden = false
    }
    body.scrollTop = restore?.scrollTop ?? 0
    const focusTarget = restore?.trigger ?? heading
    focusTarget.focus({ preventScroll: true })
    document.dispatchEvent(new Event('site-panel-open'))
  }

  function closePanel() {
    if (!panel.open) return
    panel.close()
    // Keep the current view rendered while the dialog shrinks out of view.
    panel.inert = true
    backdrop.hidden = true
    main.inert = false
    updateControls()
    previousView = undefined
    returnFocus?.focus({ preventScroll: true })
    returnFocus = undefined
    document.dispatchEvent(new Event('site-panel-close'))
  }

  fullscreenButton.addEventListener('click', toggleFullscreen)

  document.addEventListener('click', event => {
    if (event.defaultPrevented || !(event.target instanceof Element)) return
    const trigger = event.target.closest<HTMLElement>('[data-panel-open], [data-panel-close], [data-panel-home]')
    if (!trigger) return

    if (trigger instanceof HTMLAnchorElement && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return
    if (trigger.hasAttribute('data-panel-close') || (trigger.hasAttribute('data-panel-home') && main.matches('.room-page') && panel.open)) {
      event.preventDefault()
      closePanel()
      return
    }
    const view = views.get(trigger.dataset.panelOpen ?? '')
    if (view) {
      event.preventDefault()
      const open = () => openView(view, trigger)
      if (trigger.hasAttribute('data-spot') && !panel.open) {
        const focus = new CustomEvent('room-spot-focus', { bubbles: true, cancelable: true, detail: open })
        if (!trigger.dispatchEvent(focus)) return
      }
      open()
    }
  })

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !panel.open) return
    event.preventDefault()
    if (panel.classList.contains('is-fullscreen')) {
      toggleFullscreen()
      return
    }
    closePanel()
  })
}
