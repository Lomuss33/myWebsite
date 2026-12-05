// Draws Home's top roller band on one 2D canvas. The CSS version used a 3D
// element for every polygon face, about 200 compositor layers that Chrome had
// to re-layerize whenever anything on the page repainted. The top band is pure
// wireframe (transparent faces, bordered edges), so nothing occludes anything
// and the same transform chain can be projected and filled as flat quads.
//
// The geometry mirrors the former markup exactly:
//   scene    translate(left, top) scale(stretchX, 1) rotateX(60deg) rotateZ(tilt)
//   assembly translate(rowX + travel * e, rowY)                (home-roller-slide)
//   roller   rotateY(a) translateZ(radius) rotateY(-angle / 2)  (home-roller-roll)
//   face     rotateY(face * angle) translateZ(-2em), a bordered 4em-high rect
//   strip    a bordered 160em × 4em rect with a .125em line every segment
// under `perspective: 2000px` from the band's top centre. Both animations run
// 2.4s ease-in-out with the row's negative delay.

const PERSPECTIVE = 2000
const DURATION = 2400
const SCENE_TILT_X = 60
const STRIP_LENGTH = 160

export function topRollerScene({width, height, rows, tilt, rowStep}) {
    const unit = height / 10.8
    const topSpan = (rows.length - 1) * rowStep / Math.sin(tilt * Math.PI / 180) + 6
    const stretchX = width * 1.08 / (topSpan * unit)
    return {
        width, height, unit, tilt,
        rows: rows.map((row, index) => ({
            ...row,
            rowX: rowStep * index / Math.tan(tilt * Math.PI / 180) * unit,
            rowY: -rowStep * index * unit,
            phase: -row.i * 0.13 - index * 0.08,
            secondary: index % 4 === 2,
        })),
        matrix: new DOMMatrix(`translate(${2 * unit * stretchX - width * 0.04}px, ${height * 0.58}px) ` +
            `scale(${stretchX}, 1) rotateX(${SCENE_TILT_X}deg) rotateZ(${tilt}deg)`),
    }
}

/** Draw the scene at `time` milliseconds; `still` draws the unanimated pose. */
export function drawTopRollers(context, scene, {time, still, dpr, accent, secondary}) {
    const {width, height, unit} = scene
    // Chrome rounds borders thinner than 1px up to 1px, and others down to
    // whole device pixels.
    const cssBorder = 0.125 * unit
    const border = cssBorder < 1 ? 1 : Math.floor(cssBorder * dpr) / dpr
    const line = 0.125 * unit
    const halfHeight = 2 * unit
    const stripLeft = -1
    const stripRight = -1 + STRIP_LENGTH * unit
    const base = fromDOMMatrix(scene.matrix)
    const assembly = new Float64Array(16)
    const roller = new Float64Array(16)
    const face = new Float64Array(16)

    context.setTransform(dpr, 0, 0, dpr, 0, 0)
    context.clearRect(0, 0, width, height)

    for(const colorKey of ["accent", "secondary"]) {
        context.beginPath()
        for(const row of scene.rows) {
            if(row.secondary !== (colorKey === "secondary")) continue
            const progress = still ? 0 : (((time / 1000 - row.phase) * 1000 / DURATION) % 1 + 1) % 1
            const eased = still ? 0 : easeInOut(progress)
            const segment = row.topLength * unit
            assembly.set(base)
            translate(assembly, row.rowX + segment * eased, row.rowY, 0)

            // Strip and its segment lines, in the assembly plane. The lines
            // run away from the canvas as x grows, so stop at the first one
            // that has left it after another was visible.
            const stripShown = addRing(context, assembly, scene, stripLeft, -halfHeight, stripRight, halfHeight, border)
            let seen = false
            for(let x = stripLeft + border; stripShown && x < stripRight - border; x += segment) {
                const drawn = addRect(context, assembly, scene, x, -halfHeight + border, Math.min(x + line, stripRight - border), halfHeight - border)
                if(drawn) seen = true
                else if(seen) break
            }

            // Roller faces.
            roller.set(assembly)
            rotateY(roller, row.angle / 2 - row.angle * eased)
            translate(roller, 0, 0, row.topRadius * unit)
            rotateY(roller, -row.angle / 2)
            const halfWidth = segment / 2
            for(let index = 0; index < row.sides; index++) {
                face.set(roller)
                rotateY(face, index * row.angle)
                if(row.i !== 1) translate(face, 0, 0, -2 * unit)
                addRing(context, face, scene, -halfWidth, -halfHeight, halfWidth, halfHeight, border)
            }
        }
        context.fillStyle = colorKey === "secondary" ? secondary : accent
        context.fill("nonzero")
    }
}

// Column-major 4×4 matrices, as DOMMatrix stores them, composed in place:
// each call right-multiplies, matching CSS transform lists read left to right.
function fromDOMMatrix(m) {
    return Float64Array.of(m.m11, m.m12, m.m13, m.m14, m.m21, m.m22, m.m23, m.m24,
        m.m31, m.m32, m.m33, m.m34, m.m41, m.m42, m.m43, m.m44)
}

function translate(m, x, y, z) {
    for(let r = 0; r < 4; r++) m[12 + r] += x * m[r] + y * m[4 + r] + z * m[8 + r]
}

function rotateY(m, degrees) {
    const radians = degrees * Math.PI / 180
    const c = Math.cos(radians), s = Math.sin(radians)
    for(let r = 0; r < 4; r++) {
        const x = m[r], z = m[8 + r]
        m[r] = c * x - s * z
        m[8 + r] = s * x + c * z
    }
}

// Project a local point through `m`, then the band's perspective (origin at
// the band's top centre).
const points = Array.from({length: 4}, () => [0, 0])
const inner = Array.from({length: 4}, () => [0, 0])
function project(m, scene, x, y, out) {
    const px = m[0] * x + m[4] * y + m[12]
    const py = m[1] * x + m[5] * y + m[13]
    const pz = m[2] * x + m[6] * y + m[14]
    const pw = m[3] * x + m[7] * y + m[15]
    const originX = scene.width / 2
    const scale = 1 / (pw - pz / PERSPECTIVE)
    out[0] = originX + (px - originX * pw) * scale
    out[1] = py * scale
}

function quad(m, scene, x0, y0, x1, y1, out) {
    project(m, scene, x0, y0, out[0])
    project(m, scene, x1, y0, out[1])
    project(m, scene, x1, y1, out[2])
    project(m, scene, x0, y1, out[3])
    return out
}

function offscreen(quadPoints, scene) {
    let left = true, right = true, above = true, below = true
    for(const [x, y] of quadPoints) {
        if(x >= -4) left = false
        if(x <= scene.width + 4) right = false
        if(y >= -4) above = false
        if(y <= scene.height + 4) below = false
    }
    return left || right || above || below
}

// Append a quad with a fixed winding, so overlapping shapes from front- and
// back-facing planes add up instead of cancelling under nonzero fill.
function addQuad(context, q, clockwise) {
    const area = (q[0][0] - q[2][0]) * (q[1][1] - q[3][1]) - (q[1][0] - q[3][0]) * (q[0][1] - q[2][1])
    const order = (area > 0) === clockwise ? [0, 1, 2, 3] : [3, 2, 1, 0]
    context.moveTo(q[order[0]][0], q[order[0]][1])
    context.lineTo(q[order[1]][0], q[order[1]][1])
    context.lineTo(q[order[2]][0], q[order[2]][1])
    context.lineTo(q[order[3]][0], q[order[3]][1])
    context.closePath()
}

function addRect(context, m, scene, x0, y0, x1, y1) {
    const outer = quad(m, scene, x0, y0, x1, y1, points)
    if(offscreen(outer, scene)) return false
    addQuad(context, outer, true)
    return true
}

// A bordered rectangle: the outer edge with the inner edge as a hole.
function addRing(context, m, scene, x0, y0, x1, y1, border) {
    const outer = quad(m, scene, x0, y0, x1, y1, points)
    if(offscreen(outer, scene)) return false
    addQuad(context, outer, true)
    addQuad(context, quad(m, scene, x0 + border, y0 + border, x1 - border, y1 - border, inner), false)
    return true
}

// CSS `ease-in-out`: cubic-bezier(0.42, 0, 0.58, 1).
function easeInOut(progress) {
    const x1 = 0.42, x2 = 0.58
    const sampleX = t => ((1 - 3 * x2 + 3 * x1) * t + (3 * x2 - 6 * x1)) * t * t + 3 * x1 * t
    const sampleY = t => ((1 - 3 + 0) * t + (3 - 0)) * t * t
    let low = 0, high = 1, t = progress
    for(let i = 0; i < 24; i++) {
        const x = sampleX(t)
        if(Math.abs(x - progress) < 1e-6) break
        if(x < progress) low = t
        else high = t
        t = (low + high) / 2
    }
    return sampleY(t)
}
