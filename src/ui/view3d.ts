import type { Placement, Enclosure } from '../core/assembly.ts'
import { shapes, swatches } from '../core/assembly.ts'
import { itemKey } from '../core/project.ts'
import { mesh } from './mesh.ts'

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 origin;
layout(location=3) in vec3 rowX;
layout(location=4) in vec3 rowY;
layout(location=5) in vec3 rowZ;
layout(location=6) in vec3 tint;
layout(location=7) in vec2 data;
uniform vec3 center;
uniform mat3 camera;
uniform vec3 scale;
uniform vec2 pan;
uniform float stepNo;
uniform float highlight;
uniform int mode;
out vec3 rgb;
void main(){
  if (data.x > stepNo || (mode == 2 && highlight != data.y)) {
    gl_Position=vec4(3.,3.,3.,1.);
    rgb=vec3(0.);
    return;
  }
  mat3 basis=transpose(mat3(rowX,rowY,rowZ));
  vec3 p=camera*(basis*position+origin-center);
  gl_Position=vec4(p*scale+vec3(pan,0.),1.);
  vec3 n=normalize(camera*transpose(inverse(basis))*normal);
  vec3 light=normalize(vec3(-0.45,0.86,0.32));
  float direct=max(0.,dot(n,light));
  float spec=pow(max(0.,dot(n,normalize(light+vec3(0.,0.,1.)))),28.);
  vec3 lit=tint*(0.68+0.38*direct+0.055*n.y)+vec3(0.135*spec);
  rgb=mode==1?mix(vec3(0.93,0.94,0.955),lit,0.19):mode==2?vec3(1.,0.39,0.075)*(0.72+0.44*direct):lit;
}`
const fragment = `#version 300 es
precision highp float;
in vec3 rgb;
out vec4 color;
void main(){color=vec4(rgb,1.);}`

type Batch = { vao: WebGLVertexArrayObject; vertices: number; copies: number }
export function createView(canvas: HTMLCanvasElement, pieces: Placement[], interior: Enclosure) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    premultipliedAlpha: false,
  })
  if (!gl)
    throw new Error('3D preview needs WebGL 2. The parts list and step counts are still available.')
  function shader(g: WebGL2RenderingContext, type: number, code: string) {
    const instance = g.createShader(type)
    if (!instance) throw new Error('Unable to allocate a 3D shader.')
    g.shaderSource(instance, code)
    g.compileShader(instance)
    if (!g.getShaderParameter(instance, g.COMPILE_STATUS))
      throw new Error('Preview shader failed. ' + g.getShaderInfoLog(instance))
    return instance
  }
  const program = gl.createProgram()
  if (!program) throw new Error('The preview could not start.')
  for (const [kind, text] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const instance = shader(gl, kind, text)
    gl.attachShader(program, instance)
    gl.deleteShader(instance)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error('Preview shader link failed. ' + gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  const buffers: WebGLBuffer[] = []
  const batches: Batch[] = []
  const groups = new Map(interior.groups.map((g, i) => [itemKey(g), i + 1]))
  const types = new Map<string, number[]>()
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  let unknown = 0,
    uncolored = 0
  for (const [index, p] of pieces.entries()) {
    const s = shapes.get(p.part)
    const color = swatches.get(p.color)
    if (!s) unknown++
    if (!color) uncolored++
    const kind = s ? p.part : ''
    const values = types.get(kind) || []
    const hex = Number.parseInt(!s ? 'db448f' : color ? color[1].slice(1) : '9ba6af', 16)
    const t = p.transform
    values.push(
      ...t,
      (hex >> 16) / 255,
      ((hex >> 8) & 255) / 255,
      (hex & 255) / 255,
      p.step,
      interior.indices.has(index) ? groups.get(itemKey(p))! : 0,
    )
    types.set(kind, values)
    for (let i = 0; i < 3; i++) {
      const r = 3 + 3 * i
      const mid = s ? t[i] + t[r + 1] * (4 * s[2] - 2) : t[i]
      const extent = s
        ? Math.abs(t[r]) * s[0] * 10 +
          Math.abs(t[r + 1]) * (4 * s[2] + 2) +
          Math.abs(t[r + 2]) * s[1] * 10
        : 7
      low[i] = Math.min(low[i], mid - extent)
      high[i] = Math.max(high[i], mid + extent)
    }
  }
  const center = low.map((v, i) => (v + high[i]) / 2)
  const span = high.map((v, i) => v - low[i])
  const diagonal = Math.hypot(...span) || 1
  if (
    !Number.isFinite(Math.fround(diagonal)) ||
    center.some((v) => !Number.isFinite(Math.fround(v)))
  )
    throw new Error('Position outside the WebGL coordinate range.')
  const upload = (array: Float32Array) => {
    const buffer = gl.createBuffer()
    if (!buffer) throw new Error('Could not allocate a model buffer.')
    buffers.push(buffer)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, array, gl.STATIC_DRAW)
  }
  const attribute = (
    location: number,
    n: number,
    stride: number,
    offset: number,
    perInstance = false,
  ) => {
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, n, gl.FLOAT, false, stride * 4, offset * 4)
    if (perInstance) gl.vertexAttribDivisor(location, 1)
  }
  for (const [type, instances] of types) {
    const vao = gl.createVertexArray()
    if (!vao) throw new Error('Could not allocate the 3D preview.')
    gl.bindVertexArray(vao)
    const geometry = mesh(shapes.get(type))
    upload(geometry)
    attribute(0, 3, 6, 0)
    attribute(1, 3, 6, 3)
    upload(new Float32Array(instances))
    for (let i = 0; i < 5; i++) attribute(i + 2, 3, 17, i * 3, true)
    attribute(7, 2, 17, 15, true)
    batches.push({ vao, vertices: geometry.length / 6, copies: instances.length / 17 })
  }
  if (gl.getError() !== gl.NO_ERROR)
    throw new Error('The browser could not upload this model to the GPU.')
  const uniform = (name: string) => gl.getUniformLocation(program, name)
  gl.uniform3fv(uniform('center'), center)
  let yaw = 0.53,
    tilt = 0.46,
    zoom = 1,
    shiftX = 0,
    shiftY = 0
  let step = pieces.at(-1)!.step,
    highlight = 0
  let scheduled = 0
  const draw = () => {
    scheduled = 0
    const width = Math.round(canvas.clientWidth * devicePixelRatio)
    const height = Math.round(canvas.clientHeight * devicePixelRatio)
    if (width <= 0 || height <= 0) return
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    gl.viewport(0, 0, width, height)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    const co = Math.cos(yaw),
      si = Math.sin(yaw),
      ct = Math.cos(tilt),
      st = Math.sin(tilt)
    const camera = [co, -si * st, si * ct, 0, -ct, -st, -si, -co * st, co * ct]
    gl.uniformMatrix3fv(uniform('camera'), false, camera)
    const fit = Math.min(
      width / (0.87 * span[0] + 0.51 * span[2] || 1),
      height / (0.23 * span[0] + 0.9 * span[1] + 0.39 * span[2] || 1),
    )
    const scale = 1.77 * fit * zoom
    gl.uniform3f(uniform('scale'), scale / width, scale / height, -1.7 / diagonal)
    gl.uniform2f(uniform('pan'), shiftX, shiftY)
    gl.uniform1f(uniform('stepNo'), step)
    gl.uniform1f(uniform('highlight'), highlight)
    for (const mode of highlight ? [1, 2] : [0]) {
      if (mode === 2) gl.clear(gl.DEPTH_BUFFER_BIT)
      gl.uniform1i(uniform('mode'), mode)
      for (const batch of batches) {
        gl.bindVertexArray(batch.vao)
        gl.drawArraysInstanced(gl.TRIANGLES, 0, batch.vertices, batch.copies)
      }
    }
  }

  const refresh = () => {
    if (!scheduled) scheduled = requestAnimationFrame(draw)
  }
  const viewer = {
    unknown,
    uncolored,
    update(n: number, group: number) {
      step = n
      highlight = group
      refresh()
    },
    reset() {
      yaw = 0.53
      tilt = 0.46
      zoom = 1
      shiftX = shiftY = 0
      refresh()
    },
    zoomBy(factor: number) {
      zoom = Math.max(0.1, Math.min(50, zoom * factor))
      refresh()
    },
    turn(x: number, y: number) {
      yaw += x
      tilt = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, tilt + y))
      refresh()
    },
    dispose() {
      cancelAnimationFrame(scheduled)
      watch.disconnect()
      listeners.abort()
      for (const { vao } of batches) gl.deleteVertexArray(vao)
      for (const b of buffers) gl.deleteBuffer(b)
      gl.deleteProgram(program)
    },
  }
  const watch = new ResizeObserver(refresh)
  watch.observe(canvas)
  const listeners = new AbortController()
  const listen = { signal: listeners.signal }
  type Point = [number, number]
  const contacts = new Map<number, Point>()
  const delta = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      canvas.setPointerCapture(e.pointerId)
      contacts.set(e.pointerId, [e.clientX, e.clientY])
      canvas.classList.add('grabbing')
    },
    listen,
  )
  const release = (e: PointerEvent) => {
    contacts.delete(e.pointerId)
    if (!contacts.size) canvas.classList.remove('grabbing')
  }
  canvas.addEventListener('lostpointercapture', release, listen)
  canvas.addEventListener(
    'pointermove',
    (e) => {
      const point = contacts.get(e.pointerId)
      if (!point) return
      const next: Point = [e.clientX, e.clientY]
      const dx = e.clientX - point[0],
        dy = e.clientY - point[1]
      if (contacts.size === 2) {
        const other = Array.from(contacts.values()).find((v) => v !== point)!
        viewer.zoomBy(Math.max(1, delta(next, other)) / Math.max(1, delta(point, other)))
        shiftX += dx / canvas.clientWidth
        shiftY -= dy / canvas.clientHeight
      } else if (e.shiftKey || e.buttons & 6) {
        shiftX += (2 * dx) / canvas.clientWidth
        shiftY -= (2 * dy) / canvas.clientHeight
        refresh()
      } else viewer.turn(-dx * 0.008, dy * 0.008)
      contacts.set(e.pointerId, next)
    },
    listen,
  )
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      viewer.zoomBy(Math.exp(-e.deltaY * 0.0016))
    },
    { ...listen, passive: false },
  )
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), listen)
  canvas.addEventListener(
    'keydown',
    (e) => {
      switch (e.key) {
        case 'ArrowRight':
          viewer.turn(0.17, 0)
          break
        case 'ArrowLeft':
          viewer.turn(-0.17, 0)
          break
        case 'ArrowUp':
          viewer.turn(0, 0.17)
          break
        case 'ArrowDown':
          viewer.turn(0, -0.17)
          break
        case '+':
        case '=':
          viewer.zoomBy(1.2)
          break
        case '-':
          viewer.zoomBy(1 / 1.2)
          break
        case 'Home':
          viewer.reset()
          break
        default:
          return
      }
      e.preventDefault()
    },
    listen,
  )
  refresh()
  return viewer
}
