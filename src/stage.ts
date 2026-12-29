import * as T from 'three'
import type { Artwork, Face, Net, Panel, Point } from './types'

const vec = ([x, y]: Point) => new T.Vector3(x, -y, 0)
const normal = new T.Vector3(0, 0, 1)
const { clamp, smoothstep } = T.MathUtils
const thickness = 0.38

// Фаска на срезе ловит свет даже при взгляде почти вдоль ребра.
function board(p: Panel) {
  const cx = p.x + p.w / 2
  const cy = p.y + p.h / 2
  const shape = new T.Shape(
    p.points.map(
      ([x, y]) =>
        new T.Vector2(x + (cx - x) * Math.min(0.02, 0.27 / p.w), -y - (cy - y) * Math.min(0.02, 0.27 / p.h)),
    ),
  )
  const geo = new T.ExtrudeGeometry(shape, {
    depth: thickness - 0.16,
    bevelEnabled: true,
    bevelSize: 0.08,
    bevelThickness: 0.08,
    bevelSegments: 2,
    steps: 1,
  })
  const pos = geo.getAttribute('position')
  const uv = geo.getAttribute('uv')
  const cap = geo.groups[0]!
  const edge = geo.groups[1]!
  geo.clearGroups()
  // Крышки ExtrudeGeometry обращены в разные стороны. Печать только снаружи.
  for (let i = 0; i < cap.count; i++) {
    uv.setXY(i, (pos.getX(i) - p.x) / p.w, 1 + (pos.getY(i) + p.y) / p.h)
    if (i % 3 === 0) {
      const id = pos.getZ(i) > 0 ? 0 : 1
      const group = geo.groups.at(-1)
      if (group?.materialIndex === id) group.count += 3
      else geo.addGroup(i, 3, id)
    }
  }
  geo.addGroup(edge.start, edge.count, 2)
  geo.translate(0, 0, 0.08 - thickness)
  return geo
}

function grain() {
  const size = 128
  const data = new Uint8Array(size * size * 4)
  let seed = 127
  for (let i = 0; i < data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    data[i] = data[i + 1] = data[i + 2] = seed >>> 24
    data[i + 3] = 255
  }
  const texture = new T.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

type Leaf = {
  panel: Panel
  joint: T.Group
  origin: T.Vector3
  axis: T.Vector3
  mesh: T.Mesh<T.ExtrudeGeometry, T.MeshStandardMaterial[]>
  ink: T.MeshStandardMaterial
  texture: T.CanvasTexture
  local: T.Vector3[]
  world: T.Vector3[]
}

// Тень рисуется по силуэтам всех панелей, в том числе в промежуточных
// положениях. При вращении камеры текстуру пересчитывать не требуется.
function makeShadow(size: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const texture = new T.CanvasTexture(canvas)
  const material = new T.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    color: 0x3c3023,
  })
  const plane = new T.Mesh(new T.PlaneGeometry(1, 1), material)
  const up = new T.Vector3()
  const across = new T.Vector3()
  function update(leaves: Leaf[], points: T.Vector3[], fold: number) {
    const angle = (smoothstep(fold, 0.08, 0.94) * Math.PI) / 2
    plane.rotation.x = -angle
    up.set(0, Math.sin(angle), Math.cos(angle))
    across.set(0, Math.cos(angle), -Math.sin(angle))
    let floor = Infinity
    const box = new T.Box2()
    for (const pt of points) {
      floor = Math.min(floor, pt.dot(up))
      box.expandByPoint(new T.Vector2(pt.x, pt.dot(across)))
    }
    const center = box.getCenter(new T.Vector2())
    const span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y, 1) * 1.94
    plane.scale.set(span, span, 1)
    plane.position
      .copy(across)
      .multiplyScalar(center.y)
      .addScaledVector(up, floor - 0.65)
    plane.position.x = center.x
    const scale = size / span
    ctx.clearRect(0, 0, size, size)
    // Узкая тень касается бумаги, а дальняя мягко смещена от софтбокса.
    for (const [blur, opacity, drift] of [
      [0.04, 0.22, 0.14],
      [0.012, 0.18, 0.04],
      [0.003, 0.2, 0],
    ] as const) {
      ctx.filter = 'blur(' + size * blur + 'px)'
      ctx.globalAlpha = opacity
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      for (const { world } of leaves) {
        if (world.every((p) => p.dot(up) - floor > span * (blur * 4 + 0.02))) continue
        // Одинаковое направление обхода не даёт пересекающимся теням вырезать друг друга.
        const path = world.map((pt) => {
          const height = pt.dot(up) - floor
          const offset = drift * Math.min(height + span * 0.08, span * 0.55)
          return new T.Vector2(
            size / 2 + (pt.x - center.x + offset) * scale,
            size / 2 - (pt.dot(across) - center.y + offset * 0.45) * scale,
          )
        })
        if (T.ShapeUtils.isClockWise(path)) path.reverse()
        ctx.moveTo(path[0]!.x, path[0]!.y)
        for (const pt of path) ctx.lineTo(pt.x, pt.y)
        ctx.closePath()
      }
      ctx.fill()
    }
    texture.needsUpdate = true
  }
  return {
    plane,
    update,
    up,
    dispose() {
      plane.geometry.dispose()
      texture.dispose()
      material.dispose()
    },
  }
}

export function createStage(canvas: HTMLCanvasElement, onSelect: (face: Face) => void) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true })
  const gl = renderer.getContext()
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  const software =
    debug &&
    /swiftshader|llvmpipe|softpipe|software|basic render/i.test(
      gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
    )
  const scene = new T.Scene()
  const root = new T.Group()
  const camera = new T.PerspectiveCamera(26, 1, 0.1, 10000)
  const shadow = makeShadow(software ? 256 : 512)
  const key = new T.DirectionalLight(0xfff9f0, 2.25)
  const fill = new T.DirectionalLight(0xe4eeff, 0.6)
  fill.position.set(1, 0.6, -0.5)
  scene.add(root, shadow.plane, key, key.target, fill, new T.HemisphereLight(0xfffdfa, 0xf3ebe2, 1.87))
  if (!software) {
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    renderer.shadowMap.autoUpdate = false
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    key.shadow.bias = -0.00025
    key.shadow.normalBias = 0.17
    key.shadow.radius = 3
  }
  const fiber = grain()
  const inside = new T.MeshStandardMaterial({ color: 0xfff4e3, roughness: 0.95 })
  const edge = new T.MeshStandardMaterial({ color: 0xb9a78f, roughness: 1 })
  const leaves: Leaf[] = []
  const parts = new Map<Face, Leaf>()
  const center = new T.Vector3()
  let points: T.Vector3[] = []
  let fold = 1
  let dead = false
  const orientation = new T.Quaternion()
  const target = new T.Quaternion()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let motion = 0
  let lastTime = 0

  function draw() {
    if (dead || !points.length) return
    const inverse = orientation.clone().invert()
    const ray = new T.Vector3()
    const bounds = new T.Box3()
    for (const p of points) bounds.expandByPoint(ray.copy(p).applyQuaternion(inverse))
    bounds.getCenter(center)
    const slope = Math.tan((camera.fov * Math.PI) / 360)
    let distance = 1
    // Учитываем перспективу каждого угла. Даже высокий клапан не выйдет
    // за пределы холста при смене пропорций или повороте устройства.
    for (const p of points) {
      ray.copy(p).applyQuaternion(inverse).sub(center)
      distance = Math.max(
        distance,
        ray.z + Math.max(Math.abs(ray.x) / (camera.aspect * 0.82), Math.abs(ray.y) / 0.77) / slope,
      )
    }
    camera.position.copy(center)
    camera.position.z += distance
    camera.position.applyQuaternion(orientation)
    camera.quaternion.copy(orientation)
    camera.near = distance * 0.015
    camera.far = distance * 6
    camera.updateProjectionMatrix()
    shadow.plane.material.opacity = smoothstep(
      ray.copy(normal).applyQuaternion(orientation).dot(shadow.up),
      0.03,
      0.33,
    )
    renderer.render(scene, camera)
  }

  function pose() {
    const bounds = new T.Box3()
    const t = new T.Vector3()
    for (const part of leaves) {
      const { panel, joint, axis, origin, mesh } = part
      const auxiliary = !['front', 'left', 'right', 'back', 'top', 'bottom'].includes(panel.id)
      // Пыльники прячутся под крышку чуть раньше её закрытия.
      const dust = auxiliary && !panel.id.endsWith('Lip') && panel.id !== 'glue'
      const amount = dust ? fold + 0.48 * fold * (1 - fold) : fold
      joint.quaternion.setFromAxisAngle(axis, (panel.angle ?? 0) * amount)
      joint.position.copy(origin).sub(t.copy(origin).applyQuaternion(joint.quaternion))
      mesh.position.z = auxiliary ? -0.48 * smoothstep(fold, 0.88, 1) : 0
    }
    root.updateMatrixWorld(true)
    for (const part of leaves) {
      part.local.forEach((v, i) =>
        bounds.expandByPoint(part.world[i]!.copy(v).applyMatrix4(part.mesh.matrixWorld)),
      )
    }
    shadow.update(leaves, points, fold)
    const size = bounds.getSize(t).length()
    bounds.getCenter(key.target.position)
    key.position.set(-0.68, 0.98, 0.88).multiplyScalar(size).add(key.target.position)
    const cam = key.shadow.camera
    cam.left = cam.bottom = -size * 0.56
    cam.right = cam.top = size * 0.56
    cam.near = size * 0.2
    cam.far = size * 3
    cam.updateProjectionMatrix()
    renderer.shadowMap.needsUpdate = true
  }

  function home() {
    const tilt = smoothstep(fold, 0, 1)
    target.setFromEuler(new T.Euler(-0.38 * tilt, 0.56 * tilt, 0, 'YXZ'))
  }
  function ease(time: number) {
    const dt = lastTime ? time - lastTime : 16
    lastTime = time
    const done = reduced.matches || orientation.angleTo(target) < 0.002
    if (done) orientation.copy(target)
    else orientation.slerp(target, 1 - Math.exp(-dt / 88))
    draw()
    motion = done ? 0 : requestAnimationFrame(ease)
  }
  function animate() {
    if (motion || dead) return
    lastTime = 0
    motion = requestAnimationFrame(ease)
  }
  function reset() {
    home()
    animate()
  }
  function face(id: Face) {
    const leaf = parts.get(id)
    if (!leaf) return
    leaf.mesh.getWorldQuaternion(target)
    animate()
  }
  function setFold(fraction: number) {
    const next = clamp(fraction, 0, 1)
    if (fold === next) return
    fold = next
    cancelAnimationFrame(motion)
    motion = 0
    home()
    orientation.copy(target)
    if (!points.length) return
    pose()
    draw()
  }
  function clear() {
    for (const { mesh, ink, texture } of leaves) {
      mesh.geometry.dispose()
      ink.dispose()
      texture.dispose()
    }
    leaves.length = 0
    points = []
    root.clear()
    parts.clear()
  }
  function setNet(net: Net, art: Artwork) {
    const first = !leaves.length
    clear()
    for (const panel of net.panels) {
      const local = panel.points.map(vec)
      const world = local.map((v) => v.clone())
      points.push(...world)
      const joint = new T.Group()
      const origin = panel.hinge ? vec(panel.hinge[0]) : new T.Vector3()
      const axis = panel.hinge ? vec(panel.hinge[1]).sub(origin).normalize() : normal
      const texture = new T.CanvasTexture(art[panel.id])
      texture.colorSpace = T.SRGBColorSpace
      texture.anisotropy = software ? 1 : Math.min(renderer.capabilities.getMaxAnisotropy(), 8)
      const ink = new T.MeshStandardMaterial({
        map: texture,
        roughness: 0.87,
        bumpMap: software ? null : fiber,
        bumpScale: 0.055,
      })
      const mesh = new T.Mesh(board(panel), [ink, inside, edge])
      mesh.castShadow = mesh.receiveShadow = true
      joint.add(mesh)
      const part = { panel, joint, origin, axis, mesh, ink, texture, local, world }
      leaves.push(part)
      parts.set(panel.id, part)
    }
    for (const { panel, joint } of leaves) {
      const parent = panel.parent && parts.get(panel.parent)
      ;(parent ? parent.joint : root).add(joint)
    }
    if (first) {
      home()
      orientation.copy(target)
    }
    pose()
    draw()
  }
  function setArt(art: Artwork) {
    for (const { panel, texture } of leaves) {
      const next = art[panel.id]
      if (next === texture.image) continue
      if (next.width !== texture.image.width || next.height !== texture.image.height) texture.dispose()
      texture.image = next
      texture.needsUpdate = true
    }
    draw()
  }

  const pick = new T.Raycaster()
  let drag: { id: number; x: number; y: number; start: T.Quaternion; moved: boolean } | undefined
  function down(e: PointerEvent) {
    if (e.button !== 0 || drag) return
    canvas.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, start: orientation.clone(), moved: false }
  }
  function move(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return
    const dx = drag.x - e.clientX
    const dy = drag.y - e.clientY
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true
    const rate = Math.PI / Math.max(170, Math.min(canvas.clientWidth, canvas.clientHeight) * 0.8)
    target
      .copy(drag.start)
      .multiply(new T.Quaternion().setFromEuler(new T.Euler(dy * rate, dx * rate, 0, 'YXZ')))
    animate()
  }
  function up(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return
    const click = !drag.moved && e.type === 'pointerup'
    drag = undefined
    if (!click) return
    const box = canvas.getBoundingClientRect()
    pick.setFromCamera(
      new T.Vector2(
        ((e.clientX - box.left) * 2) / box.width - 1,
        1 - ((e.clientY - box.top) * 2) / box.height,
      ),
      camera,
    )
    const hit = pick.intersectObjects(
      leaves.map((p) => p.mesh),
      false,
    )[0]
    const panel = leaves.find((p) => p.mesh === hit?.object)?.panel
    if (panel) onSelect(panel.id)
  }
  function resize() {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (!w || !h || dead) return
    camera.aspect = w / h
    const ratio = software ? 1 : clamp(window.devicePixelRatio || 1, 1.5, 2.5)
    renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false)
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('lostpointercapture', up)
  canvas.addEventListener('webglcontextrestored', draw)
  function dispose() {
    dead = true
    observer.disconnect()
    cancelAnimationFrame(motion)
    canvas.removeEventListener('pointerdown', down)
    canvas.removeEventListener('pointermove', move)
    canvas.removeEventListener('pointerup', up)
    canvas.removeEventListener('pointercancel', up)
    canvas.removeEventListener('lostpointercapture', up)
    canvas.removeEventListener('webglcontextrestored', draw)
    clear()
    shadow.dispose()
    key.shadow.dispose()
    fiber.dispose()
    edge.dispose()
    inside.dispose()
    renderer.dispose()
  }
  return { setNet, setArt, setFold, reset, face, dispose }
}
