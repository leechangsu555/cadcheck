import type {
  DwgArcEntity,
  DwgBlockRecordTableEntry,
  DwgCircleEntity,
  DwgEntity,
  DwgInsertEntity,
  DwgLineEntity,
  DwgLWPolylineEntity,
  DwgPolyline2dEntity,
  DwgPolyline3dEntity
} from '@mlightcad/libredwg-web'
import { DrawingBuilder, type ShapeMeta } from '../model/builder'
import type { ClipRegion } from '../model/clip'
import type { Drawing } from '../model/types'
import { aciToHex, trueColorToHex } from './aci'
import { placeClip, readXclips, type XclipMap } from './xclip'
import type { CadDoc } from './xref'
import {
  IDENTITY,
  apply,
  det,
  isConformal,
  multiply,
  ocsMatrix,
  rotate,
  scale,
  translate,
  uniformScale,
  type Mat2D
} from './transform'

const MAX_BLOCK_DEPTH = 32
const MAX_ARRAY_COPIES = 10_000
const ARC_TESSELLATION_STEP = Math.PI / 32
const TWO_PI = Math.PI * 2

// libredwg 의 LWPOLYLINE flag 비트 (DWG 기준: 512 = 닫힘)
const LWPLINE_CLOSED = 512
// POLYLINE flag 비트 (DXF 70 과 동일)
const PLINE_CLOSED = 1
const PLINE_CURVE_OR_SPLINE_FIT = 2 | 4
const PLINE_MESH = 16 | 64

/** 도면(본 도면 또는 외부 참조) 1개를 펼칠 때 필요한 정보 */
interface DocScope {
  doc: CadDoc
  blocks: Map<string, DwgBlockRecordTableEntry>
  /** INSERT 핸들 → XCLIP 경계 */
  xclips: XclipMap
  /** 외부 참조 레이어 접두어 — AutoCAD 와 같은 "참조이름|" (본 도면은 '') */
  prefix: string
}

interface Ctx {
  scope: DocScope
  /** 외부 참조 안의 객체라면 그 파일 이름 */
  xref?: string
  matrix: Mat2D
  /** 겹쳐 적용되는 XCLIP 경계들 (월드 좌표) */
  clips?: readonly ClipRegion[]
  /** 블록 안 "0" 레이어 객체가 물려받을 INSERT 의 레이어 */
  parentLayer?: string
  /** 모델 공간 최상위 객체의 핸들 (AutoCAD 에서 선택 가능한 객체) */
  rootHandle?: string
  blockPath?: string
  depth: number
  visiting: Set<string>
}

/**
 * libredwg-web 의 DwgDatabase(모델 공간) → CADCheck Drawing.
 * INSERT 와 외부 참조(XREF)는 재귀적으로 펼쳐 모든 도형을 본 도면의 월드 좌표로 변환한다.
 */
export function convertDatabase(root: CadDoc, name: string, source: Drawing['source'], parseMs: number): Drawing {
  const builder = new DrawingBuilder()
  const { db } = root

  // 레이어 이름은 대소문자를 구분하지 않는다. (블록 "02 furniture" ↔ 레이어 "02 Furniture|A-Wall")
  // 먼저 정의된 이름을 대표로 쓰므로, 본 도면이 참조 레이어에 지정한 색·끄기 상태가 우선한다.
  const canonical = new Map<string, string>()
  const layerName = (prefix: string, raw: string): string => {
    const full = prefix + raw
    const key = full.toLowerCase()
    const known = canonical.get(key)
    if (known !== undefined) return known
    canonical.set(key, full)
    return full
  }

  const openScope = (doc: CadDoc, prefix: string): DocScope => {
    for (const layer of doc.db.tables.LAYER?.entries ?? []) {
      // 참조 도면이 다시 참조하는 레이어("B|벽")는 그 참조를 펼칠 때 등록된다. "0" 은 삽입 레이어를 따른다
      if (prefix && (layer.name.includes('|') || layer.name === '0')) continue
      const color = layer.colorIndex > 0 && layer.colorIndex < 256
        ? aciToHex(layer.colorIndex)
        : layer.color > 0 ? trueColorToHex(layer.color) : '#ffffff'
      builder.defineLayer(layerName(prefix, layer.name), color, !!layer.off || layer.colorIndex < 0, !!layer.frozen)
    }
    const blocks = new Map<string, DwgBlockRecordTableEntry>()
    for (const br of doc.db.tables.BLOCK_RECORD?.entries ?? []) blocks.set(br.name, br)
    return { doc, blocks, xclips: readXclips(doc.db), prefix }
  }
  const scopes = new Map<string, DocScope>()
  const scopeOf = (doc: CadDoc, prefix: string): DocScope => {
    const key = `${prefix.toLowerCase()}\n${doc.filePath}`
    let s = scopes.get(key)
    if (!s) scopes.set(key, (s = openScope(doc, prefix)))
    return s
  }

  let unnamedInserts = 0
  let brokenClips = 0

  const visit = (e: DwgEntity, ctx: Ctx): void => {
    if (e.isInPaperSpace || builder.full) return
    const raw = e.layer || '0'
    const layer = raw === '0' ? (ctx.parentLayer ?? '0') : layerName(ctx.scope.prefix, raw)
    const meta: ShapeMeta = {
      layer,
      source: 'LINE',
      handle: ctx.rootHandle ?? e.handle,
      blockPath: ctx.blockPath,
      xref: ctx.xref,
      clips: ctx.clips
    }

    switch (e.type) {
      case 'LINE': {
        const l = e as DwgLineEntity
        // LINE 좌표는 WCS(블록 안에서는 블록 좌표계) — OCS 변환 없음
        const [x1, y1] = apply(ctx.matrix, l.startPoint.x, l.startPoint.y)
        const [x2, y2] = apply(ctx.matrix, l.endPoint.x, l.endPoint.y)
        builder.addLine({ ...meta, source: 'LINE' }, x1, y1, x2, y2)
        return
      }

      case 'LWPOLYLINE': {
        const p = e as DwgLWPolylineEntity
        addPolyline(
          builder,
          { ...meta, source: 'LWPOLYLINE' },
          multiply(ctx.matrix, ocsMatrix(p.extrusionDirection)),
          p.vertices,
          (p.flag & LWPLINE_CLOSED) !== 0,
          true
        )
        return
      }

      case 'POLYLINE2D': {
        const p = e as DwgPolyline2dEntity
        if (p.flag & PLINE_MESH) return builder.skip('POLYFACE/MESH')
        addPolyline(
          builder,
          { ...meta, source: 'POLYLINE' },
          multiply(ctx.matrix, ocsMatrix(p.extrusionDirection)),
          p.vertices,
          (p.flag & PLINE_CLOSED) !== 0,
          (p.flag & PLINE_CURVE_OR_SPLINE_FIT) === 0 // 곡선 맞춤 폴리선은 검사 제외
        )
        return
      }

      case 'POLYLINE3D': {
        const p = e as DwgPolyline3dEntity
        if (p.flag & PLINE_MESH) return builder.skip('POLYFACE/MESH')
        // 3D 폴리선은 XY 평면 투영으로 표시만 하고 길이 검사는 하지 않는다
        addPolyline(builder, { ...meta, source: 'POLYLINE' }, ctx.matrix, p.vertices, (p.flag & PLINE_CLOSED) !== 0, false)
        return
      }

      case 'ARC': {
        const a = e as DwgArcEntity
        addArc(builder, { ...meta, source: 'ARC' }, multiply(ctx.matrix, ocsMatrix(a.extrusionDirection)), a.center, a.radius, a.startAngle, a.endAngle)
        return
      }

      case 'CIRCLE': {
        const c = e as DwgCircleEntity
        addArc(builder, { ...meta, source: 'CIRCLE' }, multiply(ctx.matrix, ocsMatrix(c.extrusionDirection)), c.center, c.radius, 0, TWO_PI)
        return
      }

      case 'INSERT': {
        const ins = e as DwgInsertEntity
        builder.insertCount++
        if (!ins.name) {
          unnamedInserts++
          return
        }
        const child = ctx.scope.doc.children.get(ins.name.toLowerCase())
        const block = ctx.scope.blocks.get(ins.name)
        if (!child && !block) return builder.skip(`INSERT(블록 없음)`)
        const content = child ? child.db.entities : block!.entities
        // 찾지 못한 외부 참조는 Drawing.xrefs 로 따로 알려준다
        if (content.length === 0) return
        // 블록 이름은 도면마다 따로이므로 파일 경로까지 묶어 순환을 검사한다
        const visitKey = child ? `xref:${child.filePath}` : `${ctx.scope.doc.filePath}:${ins.name}`
        if (ctx.depth >= MAX_BLOCK_DEPTH || ctx.visiting.has(visitKey)) {
          builder.warnings.push(`블록 "${ins.name}" 이(가) 너무 깊게 중첩되었거나 자기 자신을 포함해 건너뜁니다.`)
          return
        }

        const cols = Math.max(1, ins.columnCount || 1)
        const rows = Math.max(1, ins.rowCount || 1)
        if (cols * rows > MAX_ARRAY_COPIES) {
          builder.warnings.push(`배열 블록 "${ins.name}" (${cols}×${rows}) 이 너무 커서 건너뜁니다.`)
          return
        }

        const childBase = child?.db.header?.INSBASE as { x: number; y: number } | undefined
        const base = (child ? childBase : block!.basePoint) ?? { x: 0, y: 0 }
        const ocs = multiply(ctx.matrix, ocsMatrix(ins.extrusionDirection))
        const visiting = new Set(ctx.visiting).add(visitKey)
        const childPath = ctx.blockPath ? `${ctx.blockPath}>${ins.name}` : ins.name
        const scope = child ? scopeOf(child, `${ins.name}|`) : ctx.scope

        const boundary = ctx.scope.xclips.get(ins.handle)
        let clips = ctx.clips
        if (boundary === null) brokenClips++

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols && !builder.full; c++) {
            // T(삽입점) · R(회전) · T(배열 오프셋) · S(축척) · T(-기준점)
            let local = translate(ins.insertionPoint.x, ins.insertionPoint.y)
            local = multiply(local, rotate(ins.rotation || 0))
            local = multiply(local, translate(c * (ins.columnSpacing || 0), r * (ins.rowSpacing || 0)))
            local = multiply(local, scale(ins.xScale || 1, ins.yScale || 1))
            local = multiply(local, translate(-base.x, -base.y))
            const matrix = multiply(ocs, local)
            // 배열 삽입이면 첫 칸 기준의 경계 하나로 배열 전체를 자른다
            if (boundary && r === 0 && c === 0) {
              const region = placeClip(boundary, matrix)
              if (region) clips = [...(ctx.clips ?? []), region]
              else brokenClips++
            }
            const childCtx: Ctx = {
              scope,
              matrix,
              clips,
              parentLayer: layer,
              // 외부 참조 안에서는 "그 파일을 열었을 때" 찾을 수 있는 핸들·블록 경로를 쓴다
              xref: child ? child.fileName : ctx.xref,
              rootHandle: child ? undefined : (ctx.rootHandle ?? ins.handle),
              blockPath: child ? undefined : childPath,
              depth: ctx.depth + 1,
              visiting
            }
            for (const c2 of content) visit(c2, childCtx)
          }
        }
        return
      }

      default:
        builder.skip(e.type)
    }
  }

  const rootCtx: Ctx = {
    scope: scopeOf(root, ''),
    matrix: IDENTITY,
    depth: 0,
    visiting: new Set([`xref:${root.filePath}`])
  }
  for (const e of db.entities) visit(e, rootCtx)

  if (unnamedInserts > 0) {
    builder.warnings.push(`이름을 읽지 못한 블록 참조 ${unnamedInserts}개를 건너뛰었습니다.`)
  }

  if (brokenClips > 0) {
    builder.warnings.push(`XCLIP 경계를 해석하지 못한 참조/블록 ${brokenClips}개는 자르지 않고 전체를 표시·검사합니다.`)
  }

  return builder.build(name, source, Number(db.header?.INSUNITS ?? 0), parseMs)
}

function addPolyline(
  builder: DrawingBuilder,
  meta: ShapeMeta,
  m: Mat2D,
  vertices: ReadonlyArray<{ x: number; y: number; bulge?: number }>,
  closed: boolean,
  checkable: boolean
): void {
  const mirrored = det(m) < 0
  const conformal = isConformal(m)
  const pts = vertices.map((v) => {
    const [x, y] = apply(m, v.x, v.y)
    // 미러되면 회전 방향이 뒤집히므로 bulge 부호도 반전
    return { x, y, bulge: (v.bulge ?? 0) * (mirrored ? -1 : 1) }
  })

  if (conformal) {
    builder.addPolyline(meta, pts, closed, checkable)
    return
  }
  // 비균등 축척 블록 안의 곡선 구간은 타원이 되므로 선분으로 근사(검사 제외)
  const n = vertices.length
  const count = closed ? n : n - 1
  for (let i = 0; i < count; i++) {
    const a = vertices[i]!
    const b = vertices[(i + 1) % n]!
    if (Math.abs(a.bulge ?? 0) < 1e-12) {
      const [x1, y1] = apply(m, a.x, a.y)
      const [x2, y2] = apply(m, b.x, b.y)
      builder.addLine(meta, x1, y1, x2, y2, checkable, i)
    } else {
      tessellateBulge(builder, meta, m, a.x, a.y, b.x, b.y, a.bulge ?? 0)
    }
  }
}

function addArc(
  builder: DrawingBuilder,
  meta: ShapeMeta,
  m: Mat2D,
  center: { x: number; y: number },
  radius: number,
  startAngle: number,
  endAngle: number
): void {
  const full = Math.abs(endAngle - startAngle) >= TWO_PI - 1e-12 || (startAngle === 0 && endAngle === TWO_PI)
  if (isConformal(m)) {
    const [cx, cy] = apply(m, center.x, center.y)
    const r = radius * uniformScale(m)
    if (full) return builder.addArc(meta, cx, cy, r, 0, TWO_PI)
    const angleOf = (t: number): number => {
      const [x, y] = apply(m, center.x + radius * Math.cos(t), center.y + radius * Math.sin(t))
      return Math.atan2(y - cy, x - cx)
    }
    const a1 = angleOf(startAngle)
    const a2 = angleOf(endAngle)
    // 미러되면 반시계 → 시계 방향이 되므로 시작/끝을 바꿔 다시 반시계로
    return det(m) < 0 ? builder.addArc(meta, cx, cy, r, a2, a1) : builder.addArc(meta, cx, cy, r, a1, a2)
  }
  // 비균등 축척 → 타원. 선분으로 근사 (검사 제외)
  let sweep = endAngle - startAngle
  if (full) sweep = TWO_PI
  else if (sweep <= 0) sweep += TWO_PI
  const steps = Math.max(8, Math.ceil(sweep / ARC_TESSELLATION_STEP))
  let [px, py] = apply(m, center.x + radius * Math.cos(startAngle), center.y + radius * Math.sin(startAngle))
  for (let i = 1; i <= steps; i++) {
    const t = startAngle + (sweep * i) / steps
    const [x, y] = apply(m, center.x + radius * Math.cos(t), center.y + radius * Math.sin(t))
    builder.addLine(meta, px, py, x, y, false)
    px = x
    py = y
  }
}

function tessellateBulge(
  builder: DrawingBuilder,
  meta: ShapeMeta,
  m: Mat2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bulge: number
): void {
  const chord = Math.hypot(x2 - x1, y2 - y1)
  if (chord < 1e-12) return
  const theta = 4 * Math.atan(bulge)
  const r = chord / (2 * Math.abs(Math.sin(theta / 2)))
  const h = (chord / 2) * ((1 - bulge * bulge) / (2 * bulge))
  const cx = (x1 + x2) / 2 - ((y2 - y1) / chord) * h
  const cy = (y1 + y2) / 2 + ((x2 - x1) / chord) * h
  const a1 = Math.atan2(y1 - cy, x1 - cx)
  const steps = Math.max(4, Math.ceil(Math.abs(theta) / ARC_TESSELLATION_STEP))
  let [px, py] = apply(m, x1, y1)
  for (let i = 1; i <= steps; i++) {
    const t = a1 + (theta * i) / steps
    const [x, y] = apply(m, cx + r * Math.cos(t), cy + r * Math.sin(t))
    builder.addLine(meta, px, py, x, y, false)
    px = x
    py = y
  }
}
