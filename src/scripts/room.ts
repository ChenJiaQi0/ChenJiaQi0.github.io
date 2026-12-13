import * as THREE from 'three'
import { loadResident, type ActivitySites } from './resident'
import { registerRoomCanvasCapturer } from './liquid-theme/site-theme'
import type { SiteSection } from '../site-sections'

type Parent = THREE.Object3D
type Point = [number, number, number]

const colors = {
  cream: 0xffedcc,
  white: 0xfff7e6,
  sand: 0xefcf94,
  timber: 0xc78f61,
  dark: 0x294e51,
  teal: 0x4c9c96,
  red: 0xe77959,
  yellow: 0xf7b443,
}

const materials = new Map<number, THREE.MeshStandardMaterial>()

function solid(parent: Parent, geometry: THREE.BufferGeometry, color: number, [x, y, z]: Point, shadows = true) {
  let material = materials.get(color)
  if (!material) {
    material = new THREE.MeshStandardMaterial({ color, roughness: .86, flatShading: true })
    materials.set(color, material)
  }
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(x, y, z)
  mesh.castShadow = shadows
  mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function box(parent: Parent, size: Point, color: number, location: Point) {
  return solid(parent, new THREE.BoxGeometry(...size), color, location)
}

function disc(parent: Parent, radius: number, depth: number, color: number, location: Point, sides = 72, shadows = true) {
  return solid(parent, new THREE.CylinderGeometry(radius, radius, depth, sides), color, location, shadows)
}

function ring(parent: Parent, radius: number, width: number, color: number, location: Point, angle = 0, arc = Math.PI * 2) {
  const mesh = solid(parent, new THREE.RingGeometry(radius, radius + width, 80, 1, angle, arc), color, location, false)
  mesh.rotation.x = -Math.PI / 2
  return mesh
}

function rounded(parent: Parent, size: Point, color: number, location: Point, detail = 1) {
  const mesh = solid(parent, new THREE.IcosahedronGeometry(1, detail), color, location)
  mesh.scale.set(...size)
  return mesh
}

function group(parent: Parent, [x, y, z]: Point, spot?: SiteSection) {
  const item = new THREE.Group()
  item.position.set(x, y, z)
  if (spot) item.userData.spot = spot
  parent.add(item)
  return item
}

function makeIsland(scene: THREE.Scene) {
  disc(scene, 6.82, .09, 0x61b8c5, [0, -.57, 0], 96, false)
  disc(scene, 6.44, .025, 0x74c7cf, [0, -.518, 0], 96, false)
  disc(scene, 5.91, .025, 0x8bd5d4, [0, -.502, 0], 96, false)
  disc(scene, 5.30, .025, 0x9fe0d6, [0, -.486, 0], 96, false)
  ring(scene, 4.73, .07, 0xfff6d9, [0, -.467, 0])
  ring(scene, 5.34, .047, 0xd4f5ea, [0, -.47, 0], .28, 1.9)
  ring(scene, 5.76, .038, 0xb9e7e3, [0, -.474, 0], 2.8, 2.15)
  ring(scene, 6.14, .045, 0xa7e0e3, [0, -.485, 0], -.52, 2.75)
  ring(scene, 6.49, .026, 0xa8e1e3, [0, -.514, 0], 2.62, 2.1)
  solid(scene, new THREE.CylinderGeometry(4.51, 4.78, .44, 78), colors.sand, [0, -.235, 0])
  disc(scene, 4.51, .045, colors.cream, [0, -.011, 0], 78)

  for (let index = 0; index < 46; index++) {
    const angle = index * 2.39996
    const radius = .75 + Math.sqrt(index / 46) * 3.64
    const size = .016 + (index % 5) * .006
    rounded(scene, [size, .008, size * .7], index % 3 ? 0xe5c991 : 0xf8dfa7, [
      Math.cos(angle) * radius, .012, Math.sin(angle) * radius,
    ], 0)
  }

  rounded(scene, [.33, .105, .24], 0x94a39a, [-4.75, -.44, 2.92])
  rounded(scene, [.23, .135, .38], 0xa9ad96, [5.12, -.43, -1.7])
  rounded(scene, [.13, .07, .13], 0x8a9d93, [5.34, -.422, -1.45])
  rounded(scene, [.15, .07, .2], 0xc1af88, [-4.0, .018, -.7])
  rounded(scene, [.19, .05, .12], 0xdcc38e, [3.45, .015, 1.89])
}

function plant(parent: Parent, location: Point, scale: number, color: number) {
  const pot = group(parent, location)
  pot.scale.setScalar(scale)
  solid(pot, new THREE.CylinderGeometry(.21, .14, .32, 10), color, [0, .16, 0])
  disc(pot, .17, .023, 0x795845, [0, .326, 0], 10)
  const leaves: [number, number, number, number][] = [
    [-.13, .55, .02, .48], [.13, .58, -.02, -.47], [0, .66, .06, -.13],
    [-.19, .47, .06, .82], [.1, .47, .17, -.39],
  ]
  for (const [index, [x, y, z, lean]] of leaves.entries()) {
    const leaf = rounded(pot, [.085, .23, .053], index % 2 ? 0x699b72 : 0x478a71, [x, y, z])
    leaf.rotation.z = lean
    leaf.rotation.x = index * .42
  }
  return pot
}

function woodenChair(parent: Parent, location: Point, angle: number) {
  const chair = group(parent, location)
  chair.rotation.y = angle
  for (const x of [-.25, .25]) {
    for (const z of [-.21, .21]) box(chair, [.065, .34, .065], colors.timber, [x, .17, z])
    box(chair, [.065, .48, .065], colors.timber, [x, .54, -.23])
  }
  box(chair, [.58, .09, .53], colors.teal, [0, .345, 0])
  box(chair, [.58, .21, .075], colors.teal, [0, .70, -.23])
  return chair
}

function surfboard(parent: Parent, location: Point, color: number, lean: number, length: number) {
  const board = group(parent, location)
  board.rotation.set(.24, -.13, lean)
  const shape = new THREE.Shape()
  shape.moveTo(0, length * .5)
  shape.bezierCurveTo(.42, length * .39, .46, -length * .31, .14, -length * .48)
  shape.quadraticCurveTo(0, -length * .52, -.14, -length * .48)
  shape.bezierCurveTo(-.46, -length * .31, -.42, length * .39, 0, length * .5)
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: .045, bevelSize: .027, bevelThickness: .025, bevelSegments: 2, curveSegments: 22 })
  solid(board, geometry, color, [0, 0, 0])
  box(board, [.048, length * .91, .006], colors.white, [0, 0, .073])
  box(board, [.12, .085, .013], colors.dark, [0, -length * .40, .077])
}

function makeShack(scene: THREE.Scene) {
  const shack = group(scene, [0, 0, -1])
  box(shack, [5.95, .20, 3.52], 0xc79b6d, [0, .11, .52])
  for (let plank = 0; plank < 12; plank++) {
    box(shack, [.481, .073, 3.5], plank % 3 === 1 ? 0xe7bd8f : 0xeec89a, [
      -2.71 + plank * .493, .237, .52,
    ])
  }
  box(shack, [6.02, .095, .15], 0xd3a476, [0, .217, 2.255])
  box(shack, [3.08, .13, .30], 0xdbad7c, [.72, .071, 2.46])

  box(shack, [5.94, 2.93, .19], 0xf4e6cb, [0, 1.74, -1.19])
  for (let row = 0; row < 4; row++) {
    box(shack, [5.94, .225, .055], row % 2 ? 0x79b9b5 : 0x82c1ba, [0, .39 + row * .235, -1.066])
  }
  for (const x of [-2.92, 2.92]) {
    box(shack, [.15, 3.07, .24], colors.white, [x, 1.77, -1.13])
  }
  box(shack, [6.18, .15, .45], colors.dark, [0, 3.22, -1.11])
  box(shack, [6.25, .11, .54], colors.white, [0, 3.34, -1.08])

  const projects = group(shack, [-1.78, .25, -.62], 'projects')
  surfboard(projects, [-.24, 1.18, .05], colors.red, -.18, 2.3)
  surfboard(projects, [.35, 1.04, .18], colors.teal, .16, 2.03)

  const about = group(shack, [.71, 1.96, -1.01], 'about')
  const windowGlass = new THREE.MeshStandardMaterial({ color: 0x81c6d8, roughness: .56 })
  const pane = new THREE.Mesh(new THREE.BoxGeometry(1.72, 1.19, .058), windowGlass)
  pane.receiveShadow = true
  about.add(pane)
  for (const x of [-.88, 0, .88]) box(about, [x === 0 ? .055 : .10, 1.35, .10], colors.white, [x, 0, .032])
  for (const y of [-.648, .648]) box(about, [1.85, .10, .11], colors.white, [0, y, .038])
  box(about, [1.97, .12, .36], colors.white, [0, -.71, .11])
  box(about, [1.65, .032, .027], 0xc0ebed, [0, -.26, .038])
  rounded(about, [.31, .052, .018], colors.white, [-.40, .30, .053])
  rounded(about, [.21, .051, .018], colors.white, [.48, .13, .053])
  rounded(about, [.12, .055, .018], colors.white, [.38, .17, .054])

  const experience = group(shack, [2.26, 2.05, -1.04], 'experience')
  box(experience, [.79, .83, .09], 0xcc9a6a, [0, 0, 0])
  box(experience, [.26, .30, .024], 0xffdf9b, [-.06, .11, .062]).rotation.z = .13
  box(experience, [.22, .28, .024], 0xafc8b0, [.15, -.11, .079]).rotation.z = -.10
  box(experience, [.25, .18, .023], 0xe9a387, [-.17, -.13, .061]).rotation.z = .08
  const seat = woodenChair(shack, [2.0, .274, -.42], .16)
  const flowers = plant(shack, [2.55, .274, .49], 1.05, colors.white)

  const lights: THREE.MeshStandardMaterial[] = []
  for (let index = 0; index < 11; index++) {
    const x = -2.75 + index * .545
    const y = 3.08 - .22 * (1 - (x / 2.78) ** 2)
    const socket = box(shack, [.028, .11, .033], colors.dark, [x, y + .036, -.945])
    socket.rotation.z = x * -.045
    const bulb = rounded(shack, [.047, .054, .037], 0xffecad, [x, y - .042, -.931])
    bulb.material = bulb.material.clone()
    bulb.material.emissive.set(0xffbc5f)
    lights.push(bulb.material)
  }
  return { about, projects, experience, lights, windowGlass, seat, flowers }
}

function makeBeach(scene: THREE.Scene) {
  const umbrella = group(scene, [-2.42, 0, 1.62])
  disc(umbrella, .055, 2, colors.timber, [0, 1.02, 0], 10)
  const canopy = new THREE.BufferGeometry()
  const vertices: number[] = []
  const segments = 10
  for (let index = 0; index < segments; index++) {
    const start = index * Math.PI * 2 / segments
    const end = (index + 1) * Math.PI * 2 / segments
    vertices.push(0, 2.12, 0, Math.sin(start) * 1.02, 1.78, Math.cos(start) * 1.02, Math.sin(end) * 1.02, 1.78, Math.cos(end) * 1.02)
    canopy.addGroup(index * 3, 3, index % 2)
  }
  canopy.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  canopy.computeVertexNormals()
  const fabric = [colors.yellow, colors.white].map(color => new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: .85 }))
  const shade = new THREE.Mesh(canopy, fabric)
  shade.castShadow = true
  umbrella.add(shade)
  rounded(umbrella, [.085, .061, .085], colors.red, [0, 2.13, 0])

  const bed = group(scene, [-2.05, .012, 2.57])
  bed.rotation.y = .18
  for (const x of [-.39, .39]) {
    box(bed, [.065, .08, 2.1], colors.timber, [x, .18, 0])
    for (const z of [-.8, .8]) box(bed, [.075, .2, .08], colors.timber, [x, .1, z])
  }
  box(bed, [.83, .10, 2.14], colors.white, [0, .235, 0])
  for (const x of [-.28, 0, .28]) box(bed, [.13, .014, 2.12], colors.yellow, [x, .29, 0])
  rounded(bed, [.35, .085, .20], colors.cream, [0, .34, -.74])
  const readingChair = woodenChair(scene, [.73, .012, 2.25], 1.90)

  const writing = group(scene, [1.52, .014, 1.91], 'writing')
  disc(writing, .77, .034, 0xe39258, [0, .02, 0], 48)
  ring(writing, .65, .038, colors.white, [0, .039, 0])
  ring(writing, .53, .026, colors.white, [0, .039, 0])
  disc(writing, .27, .065, colors.dark, [0, .11, 0], 24)
  disc(writing, .071, .55, colors.dark, [0, .39, 0], 14)
  disc(writing, .58, .13, colors.white, [0, .66, 0], 40)
  for (const [index, color] of [0x609c9d, 0xd87963, 0xf4b44d].entries()) {
    box(writing, [.12, .44 - index * .04, .26], color, [-.24 + index * .115, .93 - index * .02, -.13])
  }
  const journal = group(writing, [-.22, .758, .19])
  journal.rotation.y = 1.90
  box(journal, [.52, .04, .29], colors.teal, [0, 0, 0])
  for (const x of [-.125, .125]) {
    box(journal, [.232, .026, .26], colors.white, [x, .025, 0])
    for (let line = 0; line < 3; line++) {
      box(journal, [.155 - line * .019, .002, .008], 0xbfad8d, [x, .04, -.056 + line * .045])
    }
  }
  disc(writing, .063, .13, colors.red, [.34, .794, -.14], 12)
  disc(writing, .047, .007, 0x754b39, [.34, .862, -.14], 12)
  const page = group(journal, [0, .044, 0])
  box(page, [.22, .006, .248], colors.white, [.112, 0, 0])
  for (const z of [-.065, -.02, .025]) box(page, [.15, .002, .008], 0xbfad8d, [.11, .004, z])
  return { writing, page, bed, readingChair }
}

export function mountRoom(room: HTMLElement) {
  const visual = room.querySelector<HTMLElement>('.room-visual')!
  const reset = room.querySelector<HTMLButtonElement>('#room-reset')!
  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  } catch {
    return
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  const canvas = renderer.domElement
  visual.append(canvas)

  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera()
  const sky = new THREE.HemisphereLight(0xeefaff, 0xc2aa84, 2.16)
  scene.add(sky)
  const sun = new THREE.DirectionalLight(0xffeed0, 2.05)
  sun.position.set(-5, 10, 7)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, far: 35 })
  sun.shadow.normalBias = .034
  scene.add(sun)
  const lamp = new THREE.PointLight(0xffc88a, 0, 7, 2)
  lamp.position.set(.45, 2.35, -1.08)
  scene.add(lamp)

  makeIsland(scene)
  const { about, projects, experience, lights, windowGlass, seat, flowers } = makeShack(scene)
  const { writing, page, bed, readingChair } = makeBeach(scene)
  const sites: ActivitySites = { bed, seat, flowers, window: about, readingChair, page }
  const anchors = {
    about: { object: about, offset: new THREE.Vector3(0, .92, .08), focusHeight: 0 },
    projects: { object: projects, offset: new THREE.Vector3(0, 2.60, .12), focusHeight: 1.18 },
    writing: { object: writing, offset: new THREE.Vector3(0, 1.39, 0), focusHeight: .82 },
    experience: { object: experience, offset: new THREE.Vector3(.18, .55, .08), focusHeight: 0 },
  }
  const targets = Object.fromEntries(
    Object.entries(anchors).map(([name, anchor]) => [name, {
      ...anchor,
      button: room.querySelector<HTMLButtonElement>('[data-spot="' + name + '"]')!,
    }]),
  )
  const ray = new THREE.Raycaster()
  const pointer = new THREE.Vector2()
  const projection = new THREE.Vector3()
  const startAngle = .57
  const overviewCenter = new THREE.Vector3(0, .35, 0)
  const center = overviewCenter.clone()
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const touchPoints = new Map<number, THREE.Vector2>()
  let angle = startAngle
  let zoom = 1
  let width = 0
  let height = 0
  let lost = false
  let cameraFrame = 0
  let savedView: { center: THREE.Vector3; zoom: number } | undefined
  let openAfterFocus: (() => void) | undefined
  let pinch: { distance: number; zoom: number } | undefined
  let activeSpot: SiteSection | undefined
  let drag: { id: number; x: number; y: number; angle: number; moved: boolean } | undefined

  function paint() {
    if (lost || !width || !height) return
    camera.position.set(Math.sin(angle) * 13, 10.45, Math.cos(angle) * 13).add(center)
    camera.lookAt(center)
    if (camera.zoom !== zoom) {
      camera.zoom = zoom
      camera.updateProjectionMatrix()
    }
    renderer.render(scene, camera)
    for (const { object, offset, button } of Object.values(targets)) {
      object.localToWorld(projection.copy(offset)).project(camera)
      button.style.left = (projection.x * .5 + .5) * width + 'px'
      button.style.top = (-projection.y * .5 + .5) * height + 'px'
    }
  }

  function moveCamera(destination: THREE.Vector3, targetZoom: number, duration: number, done: () => void, hold = 0) {
    cancelAnimationFrame(cameraFrame)
    cameraFrame = 0
    if (!duration || reducedMotion.matches || lost) {
      center.copy(destination)
      zoom = targetZoom
      paint()
      done()
      return
    }

    const fromCenter = center.clone()
    const fromZoom = zoom
    const start = performance.now()
    let settledAt: number | undefined
    function step(now: number) {
      if (settledAt === undefined) {
        const progress = THREE.MathUtils.clamp((now - start) / duration, 0, 1)
        const eased = progress * progress * (3 - 2 * progress)
        center.lerpVectors(fromCenter, destination, eased)
        zoom = THREE.MathUtils.lerp(fromZoom, targetZoom, eased)
        paint()
        if (progress === 1) settledAt = now
      }
      if (settledAt !== undefined && now - settledAt >= hold) {
        cameraFrame = 0
        done()
      } else {
        cameraFrame = requestAnimationFrame(step)
      }
    }
    cameraFrame = requestAnimationFrame(step)
  }

  function restoreView(duration = 360) {
    openAfterFocus = undefined
    const previous = savedView
    if (!previous) return
    moveCamera(previous.center, previous.zoom, duration, () => { savedView = undefined })
  }

  function finishFocus() {
    const open = openAfterFocus
    openAfterFocus = undefined
    open?.()
  }

  room.addEventListener('room-spot-focus', event => {
    if (lost || !(event.target instanceof HTMLButtonElement)) return
    const target = targets[event.target.dataset.spot ?? '']
    if (!target) return
    event.preventDefault()
    savedView ??= { center: center.clone(), zoom }
    openAfterFocus = (event as CustomEvent<() => void>).detail
    const destination = target.object.localToWorld(new THREE.Vector3(0, target.focusHeight, 0))
    const targetZoom = THREE.MathUtils.clamp(savedView.zoom * 1.4, width < 540 ? 2.1 : 1.85, 3)
    moveCamera(destination, targetZoom, 560, finishFocus, 140)
  })

  document.addEventListener('site-panel-open', () => {
    if (openAfterFocus) restoreView()
  })
  document.addEventListener('site-panel-close', () => restoreView())
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && openAfterFocus) restoreView()
  })

  function zoomTo(value: number) {
    const next = THREE.MathUtils.clamp(value, .68, 2.2)
    if (next === zoom) return
    zoom = next
    highlight()
    paint()
  }

  room.addEventListener('wheel', event => {
    if (lost) return
    event.preventDefault()
    if (openAfterFocus) return
    if (savedView) restoreView(0)
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1
    zoomTo(zoom * Math.exp(-event.deltaY * units * .0018))
  }, { passive: false })

  function resize() {
    width = room.clientWidth
    height = room.clientHeight
    if (!width || !height) return
    const aspect = width / height
    const vertical = Math.max(10.9, (width < 540 ? 12.7 : 13.9) / aspect) / 2
    Object.assign(camera, { left: -vertical * aspect, right: vertical * aspect, top: vertical, bottom: -vertical })
    camera.updateProjectionMatrix()
    renderer.setSize(width, height, false)
    paint()
  }

  function spotAt(event: PointerEvent): SiteSection | undefined {
    const bounds = canvas.getBoundingClientRect()
    pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.top) / bounds.height * 2)
    ray.setFromCamera(pointer, camera)
    let object: Parent | null | undefined = ray.intersectObjects(scene.children, true)[0]?.object
    while (object) {
      if (object.userData.spot) return object.userData.spot
      object = object.parent
    }
  }

  function highlight(spot?: SiteSection) {
    if (activeSpot) targets[activeSpot].button.classList.remove('is-highlighted')
    if (spot) targets[spot].button.classList.add('is-highlighted')
    activeSpot = spot
    canvas.classList.toggle('can-open', Boolean(spot))
  }

  function touchDistance() {
    const [first, second] = touchPoints.values()
    return Math.max(1, first.distanceTo(second))
  }

  canvas.addEventListener('pointerdown', event => {
    if (openAfterFocus) return
    if (savedView) restoreView(0)
    if (event.pointerType === 'touch') {
      touchPoints.set(event.pointerId, new THREE.Vector2(event.clientX, event.clientY))
      canvas.setPointerCapture(event.pointerId)
      if (touchPoints.size > 1) {
        drag = undefined
        canvas.classList.remove('is-dragging')
        if (touchPoints.size === 2) pinch = { distance: touchDistance(), zoom }
        return
      }
    }
    if (event.button !== 0 || !event.isPrimary) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, angle, moved: false }
  })
  canvas.addEventListener('pointermove', event => {
    if (openAfterFocus) return
    const touch = touchPoints.get(event.pointerId)
    if (touch) {
      touch.set(event.clientX, event.clientY)
      if (pinch) {
        zoomTo(pinch.zoom * touchDistance() / pinch.distance)
        return
      }
    }
    if (drag?.id !== event.pointerId) {
      if (!drag && event.pointerType !== 'touch') highlight(spotAt(event))
      return
    }
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    if (!drag.moved && Math.abs(dx) > 5 && Math.abs(dx) > Math.abs(dy)) {
      drag.moved = true
      canvas.setPointerCapture(event.pointerId)
      canvas.classList.add('is-dragging')
      highlight()
    }
    if (drag.moved) {
      angle = THREE.MathUtils.clamp(drag.angle - dx * .006, -.43, 1.02)
      paint()
    }
  })

  function endPointer(event: PointerEvent) {
    if (touchPoints.delete(event.pointerId) && pinch) {
      pinch = touchPoints.size >= 2 ? { distance: touchDistance(), zoom } : undefined
    }
    if (drag?.id !== event.pointerId) return
    const isTap = event.type === 'pointerup' && !drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8
    drag = undefined
    canvas.classList.remove('is-dragging')
    if (isTap) {
      const spot = spotAt(event)
      if (spot) targets[spot].button.click()
    }
  }
  canvas.addEventListener('pointerup', endPointer)
  canvas.addEventListener('pointercancel', endPointer)
  canvas.addEventListener('lostpointercapture', endPointer)
  canvas.addEventListener('pointerleave', () => {
    if (!drag?.moved) drag = undefined
    highlight()
  })

  function applySceneLighting(night: boolean) {
    sky.color.set(night ? 0x9fbbed : 0xeefaff)
    sky.intensity = night ? .92 : 2.16
    sun.color.set(night ? 0x93b6e8 : 0xffeed0)
    sun.intensity = night ? .56 : 2.05
    lamp.intensity = night ? 4 : 0
    windowGlass.emissive.set(night ? 0xfeb66b : 0x000000)
    windowGlass.emissiveIntensity = night ? .7 : 0
    lights.forEach(material => { material.emissiveIntensity = night ? 1.2 : 0 })
  }

  function syncLighting() {
    const night = document.documentElement.dataset.theme === 'dark' || room.classList.contains('is-night')
    applySceneLighting(night)
    paint()
  }
  syncLighting()
  document.addEventListener('tideline-theme-change', syncLighting)
  registerRoomCanvasCapturer((sourceCanvas, cloneCanvas, targetTheme) => {
    if (sourceCanvas !== canvas || lost) return false
    const currentNight = document.documentElement.dataset.theme === 'dark' || room.classList.contains('is-night')
    const targetNight = targetTheme === 'dark'
    try {
      applySceneLighting(targetNight)
      paint()
      const ctx = cloneCanvas.getContext('2d')
      if (!ctx) return false
      ctx.clearRect(0, 0, cloneCanvas.width, cloneCanvas.height)
      ctx.drawImage(canvas, 0, 0, cloneCanvas.width, cloneCanvas.height)
      return true
    } finally {
      applySceneLighting(currentNight)
      paint()
    }
  })
  reset.addEventListener('click', () => {
    cancelAnimationFrame(cameraFrame)
    cameraFrame = 0
    savedView = undefined
    openAfterFocus = undefined
    angle = startAngle
    center.copy(overviewCenter)
    zoom = 1
    paint()
  })
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    lost = true
    canvas.hidden = true
    room.classList.remove('is-ready')
    if (openAfterFocus) {
      cancelAnimationFrame(cameraFrame)
      cameraFrame = 0
      finishFocus()
    }
  })
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false
    canvas.hidden = false
    renderer.shadowMap.needsUpdate = true
    room.classList.add('is-ready')
    resize()
  })
  room.classList.add('is-ready')
  new ResizeObserver(resize).observe(room)
  resize()
  let resident: Awaited<ReturnType<typeof loadResident>>
  let residentFrame = 0
  let previousTime = 0
  function animateResident(now: number) {
    residentFrame = requestAnimationFrame(animateResident)
    if (now - previousTime < 1000 / 30) return
    resident!.update(Math.min((now - previousTime) / 1000, .1))
    previousTime = now
    renderer.shadowMap.needsUpdate = true
    if (!cameraFrame) paint()
  }
  function syncResident() {
    cancelAnimationFrame(residentFrame)
    if (resident && !lost && !document.hidden && !reducedMotion.matches &&
        !document.querySelector('#site-panel[open]')) {
      previousTime = performance.now()
      residentFrame = requestAnimationFrame(animateResident)
    }
  }
  document.addEventListener('visibilitychange', syncResident)
  document.addEventListener('site-panel-open', syncResident)
  document.addEventListener('site-panel-close', syncResident)
  reducedMotion.addEventListener('change', syncResident)
  canvas.addEventListener('webglcontextlost', syncResident)
  canvas.addEventListener('webglcontextrestored', syncResident)
  loadResident(scene, sites).then(controller => {
    resident = controller
    renderer.shadowMap.needsUpdate = true
    paint()
    syncResident()
  }).catch(error => console.error('小屋角色模型加载失败：', error))
}
