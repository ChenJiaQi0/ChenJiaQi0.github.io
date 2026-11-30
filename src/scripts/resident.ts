import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

export type ActivitySites = Record<'bed' | 'seat' | 'flowers' | 'window' | 'readingChair' | 'page', THREE.Object3D>
type Activity = 'rest' | 'sit' | 'water' | 'read' | 'look'
type Stop = { point: THREE.Vector3; parent?: Stop }
type Visit = { action: Activity; approach: Stop; pose: THREE.Vector3; yaw: number }
const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const random = THREE.MathUtils.randFloat
const smooth = (t: number) => THREE.MathUtils.smoothstep(t, 0, 1)
const local = (object: THREE.Object3D, x: number, y: number, z: number) => object.localToWorld(vec(x, y, z))

function makeWalkways(sites: ActivitySites) {
  // Edges are clear walking lanes. Both directions between deck and beach use the steps.
  const stop = (point: THREE.Vector3, parent?: Stop): Stop => ({ point, parent })
  const deck = .2735, sand = .012
  const middle = stop(vec(.1, deck, .35))
  const start = stop(vec(-.95, deck, .45), middle)
  const east = stop(vec(1.45, deck, .12), middle)
  const landing = stop(vec(.15, deck, 1.25), middle)
  const step = stop(vec(.15, .136, 1.46), landing)
  const beach = stop(vec(.15, sand, 1.75), step)
  const shore = stop(vec(.10, sand, 2.86), beach)
  const wander = [start, east, shore, stop(vec(-1.84, deck, -.1), start),
    stop(vec(2.35, deck, .65), east), stop(vec(-.58, sand, 3.55), shore)]
  const visits: Visit[] = []
  function chairVisit(action: 'sit' | 'read', chair: THREE.Object3D, parent: Stop, side: number) {
    visits.push({ action, approach: stop(local(chair, side, 0, .12), parent),
      pose: local(chair, 0, 0, .05), yaw: chair.rotation.y })
  }
  chairVisit('sit', sites.seat, east, -.56)
  chairVisit('read', sites.readingChair, shore, -.63)
  visits.push({ action: 'rest', approach: stop(local(sites.bed, .77, 0, .30), shore),
    pose: local(sites.bed, 0, 0, .35), yaw: sites.bed.rotation.y })
  const water = local(sites.flowers, -.82, 0, -.22)
  visits.push({ action: 'water', approach: stop(water, east), pose: water, yaw: Math.PI / 2 })
  const window = sites.window.getWorldPosition(new THREE.Vector3())
  const sill = vec(window.x, deck, window.z + .60)
  visits.push({ action: 'look', approach: stop(sill, middle), pose: sill, yaw: Math.PI })
  return { start, wander, visits }
}

function pathBetween(from: Stop, to: Stop) {
  const branch = (node?: Stop) => {
    const points: Stop[] = []
    while (node) { points.push(node); node = node.parent }
    return points
  }
  const up = branch(from), down = branch(to)
  const junction = up.find(node => down.includes(node))!
  return [...up.slice(1, up.indexOf(junction) + 1), ...down.slice(0, down.indexOf(junction)).reverse()]
}

function wateringCan(scene: THREE.Scene, hand: THREE.Object3D) {
  const can = new THREE.Group()
  can.name = 'Watering can'
  can.visible = false
  hand.add(can)
  const enamel = new THREE.MeshStandardMaterial({ color: 0xe99459, roughness: .55 })
  const part = (geometry: THREE.BufferGeometry, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geometry, enamel)
    mesh.position.set(x, y, z)
    can.add(mesh)
    return mesh
  }
  part(new THREE.CylinderGeometry(.092, .12, .20, 16), 0, -.13, .045)
  part(new THREE.TorusGeometry(.085, .016, 8, 20), 0, -.018, .04).rotation.y = Math.PI / 2
  const spout = part(new THREE.CylinderGeometry(.028, .041, .20, 12), 0, -.095, .19)
  spout.rotation.x = 1.15
  const tip = new THREE.Object3D()
  tip.position.y = .108
  spout.add(tip)
  const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(.019, 6, 4),
    new THREE.MeshStandardMaterial({ color: 0x83d5e8 }), 8)
  drops.name = 'Water droplets'
  drops.visible = false
  drops.frustumCulled = false
  scene.add(drops)
  const source = new THREE.Vector3(), drop = new THREE.Object3D()
  drop.scale.set(.8, 1.65, .8)
  return (active: number, time: number, soil: THREE.Vector3) => {
    can.visible = active > .02
    can.scale.setScalar(active)
    can.rotation.x = 1.80 + .15 * Math.sin(time * 2)
    drops.visible = active > .83
    if (!drops.visible) return
    tip.getWorldPosition(source)
    for (let i = 0; i < drops.count; i++) {
      const t = (time * 1.9 + i / drops.count) % 1
      drop.position.lerpVectors(source, soil, t)
      drop.position.y += .15 * t * (1 - t)
      drop.position.z += .035 * Math.sin(i * 2.4) * t
      drop.updateMatrix()
      drops.setMatrixAt(i, drop.matrix)
    }
    drops.instanceMatrix.needsUpdate = true
  }
}

export async function loadResident(scene: THREE.Scene, sites: ActivitySites) {
  const base = import.meta.env.BASE_URL.replace(/\/?$/, '/')
  const { scene: actor } = await new GLTFLoader().loadAsync(`${base}models/avatar.glb`)
  actor.name = 'room-resident'
  actor.traverse(object => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = object.receiveShadow = true
      object.frustumCulled = false
      // The character is decorative. Hotspot picking need not skin the mesh on the CPU.
      object.raycast = () => {}
    }
  })
  const joint = (name: string) => {
    const bone = actor.getObjectByName(name)
    if (!(bone instanceof THREE.Bone)) throw new Error('Missing character joint: ' + name)
    return bone
  }
  const hips = joint('Hips'), spine = joint('Spine'), head = joint('Head')
  const hipHeight = hips.position.y
  const limbs = ['Right', 'Left'].map(side => ({
    arm: joint(side + 'Arm'), elbow: joint(side + 'Forearm'),
    thigh: joint(side + 'Thigh'), knee: joint(side + 'Shin'), foot: joint(side + 'Foot'),
  }))
  const pour = wateringCan(scene, joint('RightHand'))
  const soil = local(sites.flowers, 0, .34, 0)
  const { start, wander, visits } = makeWalkways(sites)
  let current = start, route: Stop[] = [], visit: Visit | undefined
  let choices: Visit[] = []
  let phase: 'idle' | 'walk' | 'visit' = 'idle'
  let elapsed = 0, duration = random(.6, 1.5), clock = 0, stride = 0
  let stroll = false, arrivalYaw = .4
  actor.position.copy(start.point)
  actor.rotation.y = arrivalYaw
  scene.add(actor)

  function leave() {
    let destination: Stop
    if (stroll) {
      const options = wander.filter(node => node !== current)
      destination = options[Math.floor(Math.random() * options.length)]
      visit = undefined
    } else {
      // Draw without replacement; reshuffle every round and avoid immediate repeats.
      if (!choices.length) choices = [...visits]
      const options = choices.filter(choice => choice.approach !== current)
      visit = options[Math.floor(Math.random() * options.length)]
      choices.splice(choices.indexOf(visit), 1)
      destination = visit.approach
    }
    stroll = !stroll && Math.random() < .55
    route = pathBetween(current, destination)
    phase = 'walk'
    elapsed = 0
  }

  const delta = new THREE.Vector3()
  function walk(dt: number) {
    const next = route[0]
    delta.subVectors(next.point, actor.position)
    const distance = delta.length()
    const step = Math.min(distance, dt * .94)
    if (distance > .001) {
      const yaw = Math.atan2(delta.x, delta.z)
      const turn = Math.atan2(Math.sin(yaw - actor.rotation.y), Math.cos(yaw - actor.rotation.y))
      actor.rotation.y += turn * (1 - Math.exp(-dt * 10))
      actor.position.addScaledVector(delta, step / distance)
      stride += step * 12
    }
    if (distance <= step + .001) {
      actor.position.copy(next.point)
      current = route.shift()!
      if (!route.length) {
        phase = visit ? 'visit' : 'idle'
        arrivalYaw = actor.rotation.y
        elapsed = 0
        duration = visit ? random(5.5, 10) : random(.8, 2.6)
      }
    }
  }

  return { update(dt: number) {
    clock += dt
    elapsed += dt
    if (phase === 'walk') walk(dt)
    else if (elapsed >= duration) leave()
    const active = phase === 'visit' ? visit : undefined
    const blend = active ? smooth(elapsed / 1.05) * smooth((duration - elapsed) / 1.05) : 0
    if (active) {
      actor.position.lerpVectors(current.point, active.pose, blend)
      const angle = active.yaw - arrivalYaw
      actor.rotation.y = arrivalYaw + Math.atan2(Math.sin(angle), Math.cos(angle)) * smooth(elapsed / .65)
    }
    const action = active?.action
    actor.userData.activity = action ?? phase
    const sit = action === 'sit' || action === 'read' ? blend : 0
    const rest = action === 'rest' ? blend : 0
    const water = action === 'water' ? blend : 0
    const read = action === 'read' ? blend : 0
    const look = action === 'look' ? blend : 0
    const gait = phase === 'walk' ? smooth(elapsed / .2) * (route.length === 1 ?
      smooth(actor.position.distanceTo(route[0].point) / .18) : 1) : 0
    const breath = Math.sin(clock * 2.1)
    hips.position.y = hipHeight - .115 * sit - .03 * rest + .025 * gait * Math.abs(Math.sin(stride))
    hips.rotation.set(-1.49 * rest, 0, .035 * gait * Math.cos(stride))
    spine.rotation.set(.24 * read + .10 * water + .010 * breath, 0, 0)
    head.rotation.set(.38 * read + .20 * water - .12 * look + .12 * rest,
      (.30 * look + .09 * sit) * Math.sin(clock * .88), 0)
    const pageTurn = (elapsed % 3.4) / 3.4
    const reach = read * Math.sin(Math.PI * smooth((pageTurn - .52) / .42))
    for (const [i, limb] of limbs.entries()) {
      const side = i === 0 ? -1 : 1
      const swing = side * Math.sin(stride) * gait
      limb.thigh.rotation.x = -.49 * swing - 1.40 * sit - .06 * rest
      limb.knee.rotation.x = .48 * Math.max(0, -swing) + 1.43 * sit + .11 * rest
      limb.foot.rotation.x = -.20 * Math.max(0, -swing)
      limb.arm.rotation.set(.38 * swing - .33 * sit - .70 * read - (i === 0 ? .73 * water + .33 * reach : .13 * water),
        0, side * (.12 * rest + .07 * sit))
      limb.elbow.rotation.x = -.13 * gait - .42 * sit - .22 * read - (i === 0 ? .70 * water : 0)
    }
    sites.page.rotation.z = read * Math.PI * smooth((pageTurn - .52) / .42)
    pour(water, clock, soil)
  } }
}
