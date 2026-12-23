/**
 * CADCheck 내부 도면 모델.
 * DWG/DXF 원본 구조와 무관하게, 블록이 모두 펼쳐진 "월드 좌표 기준 도형 목록"으로 정규화한다.
 * 검증 엔진과 캔버스 렌더러는 이 모델만 사용한다.
 */

export type SourceKind = 'LINE' | 'LWPOLYLINE' | 'POLYLINE' | 'ARC' | 'CIRCLE'

export interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** 직선 선분 (LINE, 폴리선의 직선 구간) */
export interface Segment {
  id: number
  layer: string
  source: SourceKind
  /** 원본 엔티티 핸들 (AutoCAD 에서 찾을 때 사용) */
  handle: string
  /** 블록 안의 객체라면 블록 이름 경로 (예: "DOOR-900>FRAME") */
  blockPath?: string
  /** 외부 참조 안의 객체라면 그 파일 이름 (수정하려면 이 파일을 열어야 함) */
  xref?: string
  /** 폴리선이라면 몇 번째 구간인지 (0부터) */
  segIndex?: number
  /**
   * 정치수 검사 대상인지.
   * 비균등 스케일 블록 안의 호를 근사한 선분, 3D 폴리선 등은 false.
   */
  checkable: boolean
  x1: number
  y1: number
  x2: number
  y2: number
}

/** 호/원 (원은 start=0, end=2π). 각도는 라디안, 반시계 방향 */
export interface ArcShape {
  id: number
  layer: string
  source: SourceKind
  handle: string
  blockPath?: string
  xref?: string
  cx: number
  cy: number
  r: number
  start: number
  end: number
}

export interface LayerInfo {
  name: string
  /** #rrggbb */
  color: string
  off: boolean
  frozen: boolean
  segmentCount: number
  arcCount: number
}

export interface XrefInfo {
  name: string
  /** 도면에 저장된 경로 */
  savedPath: string
  status: 'loaded' | 'missing' | 'unloaded' | 'error'
  /** 실제로 읽은 파일 경로 */
  filePath?: string
  /** 이 참조를 가진 도면 파일 이름 */
  host: string
  message?: string
}

export interface Drawing {
  name: string
  source: 'dwg' | 'dxf' | 'sample'
  /** DWG $INSUNITS (4=mm, 5=cm, 6=m, 1=inch, 0=단위 없음) */
  insUnits: number
  /** 도면 1단위가 몇 mm 인지 (단위 없음이면 mm 로 가정) */
  mmPerUnit: number
  layers: LayerInfo[]
  segments: Segment[]
  arcs: ArcShape[]
  bounds: Bounds
  stats: {
    parseMs: number
    /** 지원하지 않아 건너뛴 엔티티 종류별 개수 (HATCH, TEXT 등) */
    skipped: Record<string, number>
    insertCount: number
  }
  warnings: string[]
  /** 외부 참조 목록과 읽기 결과 */
  xrefs: XrefInfo[]
}

export const EMPTY_BOUNDS: Bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 }

/** INSUNITS → mm 환산 계수 */
export function mmPerUnitOf(insUnits: number): number {
  switch (insUnits) {
    case 1: return 25.4 // inch
    case 2: return 304.8 // foot
    case 4: return 1 // mm
    case 5: return 10 // cm
    case 6: return 1000 // m
    case 14: return 100 // decimeter
    default: return 1 // 단위 없음/기타 → 건축 실무 관례상 mm
  }
}

export function unitsLabel(insUnits: number): string {
  const labels: Record<number, string> = { 0: '단위 없음(mm 가정)', 1: 'inch', 2: 'feet', 4: 'mm', 5: 'cm', 6: 'm', 14: 'dm' }
  return labels[insUnits] ?? `코드 ${insUnits}(mm 가정)`
}
