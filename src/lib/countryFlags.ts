import { getCountryInfo, normalizeCountryName } from './countries'

export type FlagShapeSpec =
  | { kind: 'h3'; colors: [string, string, string]; ratios?: [number, number, number]; centerDot?: string; centerStroke?: string; crestLeft?: string }
  | { kind: 'v3'; colors: [string, string, string]; ratios?: [number, number, number]; centerMaple?: boolean; centerDot?: string }
  | { kind: 'h2'; colors: [string, string]; cantonCrescent?: boolean; leftTri?: string }
  | { kind: 'thailand' }
  | { kind: 'leftBarH3'; bar: string; colors: [string, string, string] }
  | { kind: 'qatar' }
  | { kind: 'oman' }
  | { kind: 'chile' }
  | { kind: 'usa' }
  | { kind: 'malaysia' }
  | { kind: 'greece' }
  | { kind: 'swiss' }
  | { kind: 'nordic'; bg: string; cross: string; fimbriation?: string }
  | { kind: 'uk' }
  | { kind: 'georgia' }
  | { kind: 'commonwealth'; bg: string; starColor: string }
  | { kind: 'japan' }
  | { kind: 'korea' }
  | { kind: 'vietnam' }
  | { kind: 'china' }
  | { kind: 'turkey' }
  | { kind: 'maldives' }
  | { kind: 'brazil' }
  | { kind: 'morocco' }
  | { kind: 'saudi' }
  | { kind: 'philippines' }
  | { kind: 'srilanka' }
  | { kind: 'nepal' }
  | { kind: 'bhutan' }
  | { kind: 'kenya' }
  | { kind: 'southafrica' }
  | { kind: 'portugal' }
  | { kind: 'globe' }

const FLAG_SPECS: Record<string, FlagShapeSpec> = {
  IN: { kind: 'h3', colors: ['#FF9933', '#FFFFFF', '#138808'], centerStroke: '#000080' },
  DE: { kind: 'h3', colors: ['#111111', '#DD0000', '#FFCE00'] },
  NL: { kind: 'h3', colors: ['#AE1C28', '#FFFFFF', '#21468B'] },
  AT: { kind: 'h3', colors: ['#ED2939', '#FFFFFF', '#ED2939'] },
  RU: { kind: 'h3', colors: ['#FFFFFF', '#0039A6', '#D52B1E'] },
  ES: { kind: 'h3', colors: ['#AA151B', '#F1BF00', '#AA151B'], ratios: [1, 2, 1], crestLeft: '#AA151B' },
  AR: { kind: 'h3', colors: ['#74ACDF', '#FFFFFF', '#74ACDF'], centerDot: '#F6B40E' },
  CO: { kind: 'h3', colors: ['#FCD116', '#003893', '#CE1126'], ratios: [2, 1, 1] },
  EG: { kind: 'h3', colors: ['#CE1126', '#FFFFFF', '#111111'], centerDot: '#C09300' },
  HR: { kind: 'h3', colors: ['#FF0000', '#FFFFFF', '#171796'], centerDot: '#D62828' },
  HU: { kind: 'h3', colors: ['#CE2939', '#FFFFFF', '#477050'] },
  AZ: { kind: 'h3', colors: ['#00B5E2', '#EF3340', '#509E2F'], centerDot: '#FFFFFF' },
  TH: { kind: 'thailand' },

  IT: { kind: 'v3', colors: ['#009246', '#FFFFFF', '#CE2B37'] },
  FR: { kind: 'v3', colors: ['#002395', '#FFFFFF', '#ED2939'] },
  IE: { kind: 'v3', colors: ['#169B62', '#FFFFFF', '#FF883E'] },
  PE: { kind: 'v3', colors: ['#D91023', '#FFFFFF', '#D91023'] },
  MX: { kind: 'v3', colors: ['#006847', '#FFFFFF', '#CE1126'], centerDot: '#8B5A2B' },
  NG: { kind: 'v3', colors: ['#008751', '#FFFFFF', '#008751'] },
  CA: { kind: 'v3', colors: ['#FF0000', '#FFFFFF', '#FF0000'], ratios: [1, 2, 1], centerMaple: true },

  ID: { kind: 'h2', colors: ['#FF0000', '#FFFFFF'] },
  SG: { kind: 'h2', colors: ['#EF3340', '#FFFFFF'], cantonCrescent: true },
  CZ: { kind: 'h2', colors: ['#FFFFFF', '#D7141A'], leftTri: '#11457E' },

  AE: { kind: 'leftBarH3', bar: '#FF0000', colors: ['#00732F', '#FFFFFF', '#111111'] },
  OM: { kind: 'oman' },
  QA: { kind: 'qatar' },
  CL: { kind: 'chile' },
  US: { kind: 'usa' },
  MY: { kind: 'malaysia' },
  GR: { kind: 'greece' },

  CH: { kind: 'swiss' },
  NO: { kind: 'nordic', bg: '#BA0C2F', cross: '#00205B', fimbriation: '#FFFFFF' },
  SE: { kind: 'nordic', bg: '#006AA7', cross: '#FECC00' },
  DK: { kind: 'nordic', bg: '#C60C30', cross: '#FFFFFF' },
  FI: { kind: 'nordic', bg: '#FFFFFF', cross: '#003580' },
  IS: { kind: 'nordic', bg: '#02529C', cross: '#DC1E35', fimbriation: '#FFFFFF' },
  GB: { kind: 'uk' },
  GE: { kind: 'georgia' },
  AU: { kind: 'commonwealth', bg: '#00008B', starColor: '#FFFFFF' },
  NZ: { kind: 'commonwealth', bg: '#00247D', starColor: '#CC142B' },

  JP: { kind: 'japan' },
  KR: { kind: 'korea' },
  VN: { kind: 'vietnam' },
  CN: { kind: 'china' },
  TR: { kind: 'turkey' },
  MV: { kind: 'maldives' },
  BR: { kind: 'brazil' },
  MA: { kind: 'morocco' },
  SA: { kind: 'saudi' },
  PH: { kind: 'philippines' },
  LK: { kind: 'srilanka' },
  NP: { kind: 'nepal' },
  BT: { kind: 'bhutan' },
  KE: { kind: 'kenya' },
  ZA: { kind: 'southafrica' },
  PT: { kind: 'portugal' },
  AF: { kind: 'globe' },
}

export function resolveCountryCodeForFlag(codeOrName?: string): string {
  const raw = String(codeOrName || '').trim()
  if (!raw) return 'IN'
  const upper = raw.toUpperCase()
  if (FLAG_SPECS[upper]) return upper
  const canonical = normalizeCountryName(raw)
  const info = getCountryInfo(canonical)
  const code = info.code.toUpperCase()
  if (FLAG_SPECS[code]) return code
  return 'GLOBE'
}

export function getFlagSpec(codeOrName?: string): FlagShapeSpec {
  const code = resolveCountryCodeForFlag(codeOrName)
  return FLAG_SPECS[code] || { kind: 'globe' }
}

const SVG_NS = 'http://www.w3.org/2000/svg'

function svgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
  const el = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v))
  }
  return el
}

/**
 * Safely creates a crisp 20x14 inline vector flag SVG DOM node using createElementNS (zero innerHTML).
 */
export function createCountryFlagElement(
  codeOrName?: string,
  width = 18,
  height = 13
): SVGSVGElement {
  const spec = getFlagSpec(codeOrName)
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 30 20')
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  svg.setAttribute('aria-hidden', 'true')
  svg.style.display = 'inline-block'
  svg.style.flexShrink = '0'
  svg.style.borderRadius = '2.5px'
  svg.style.overflow = 'hidden'
  svg.style.boxShadow = '0 0 0 0.75px rgba(255,255,255,0.38)'

  const add = (tag: string, attrs: Record<string, string | number>) => {
    svg.appendChild(svgEl(tag, attrs))
  }

  switch (spec.kind) {
    case 'h3': {
      const [r0, r1, r2] = spec.ratios || [1, 1, 1]
      const total = r0 + r1 + r2
      const h0 = (r0 / total) * 20
      const h1 = (r1 / total) * 20
      const h2 = 20 - h0 - h1
      add('rect', { x: 0, y: 0, width: 30, height: h0 + 0.3, fill: spec.colors[0] })
      add('rect', { x: 0, y: h0, width: 30, height: h1 + 0.3, fill: spec.colors[1] })
      add('rect', { x: 0, y: h0 + h1, width: 30, height: h2 + 0.3, fill: spec.colors[2] })
      if (spec.centerStroke) {
        add('circle', { cx: 15, cy: 10, r: 2.5, fill: 'none', stroke: spec.centerStroke, 'stroke-width': 0.9 })
        add('circle', { cx: 15, cy: 10, r: 0.7, fill: spec.centerStroke })
      }
      if (spec.centerDot) {
        add('circle', { cx: 15, cy: 10, r: 2.1, fill: spec.centerDot })
      }
      if (spec.crestLeft) {
        add('rect', { x: 7.5, y: 7.5, width: 3.2, height: 5, rx: 0.8, fill: spec.crestLeft })
      }
      break
    }
    case 'v3': {
      const [r0, r1, r2] = spec.ratios || [1, 1, 1]
      const total = r0 + r1 + r2
      const w0 = (r0 / total) * 30
      const w1 = (r1 / total) * 30
      const w2 = 30 - w0 - w1
      add('rect', { x: 0, y: 0, width: w0 + 0.3, height: 20, fill: spec.colors[0] })
      add('rect', { x: w0, y: 0, width: w1 + 0.3, height: 20, fill: spec.colors[1] })
      add('rect', { x: w0 + w1, y: 0, width: w2 + 0.3, height: 20, fill: spec.colors[2] })
      if (spec.centerMaple) {
        add('polygon', {
          points: '15,4.2 16.4,7.8 19.6,7.2 17.8,10.2 19.6,12 15.8,12 15.6,15.8 14.4,15.8 14.2,12 10.4,12 12.2,10.2 10.4,7.2 13.6,7.8',
          fill: '#FF0000',
        })
      }
      if (spec.centerDot) {
        add('circle', { cx: 15, cy: 10, r: 2.3, fill: spec.centerDot })
      }
      break
    }
    case 'h2': {
      add('rect', { x: 0, y: 0, width: 30, height: 10.2, fill: spec.colors[0] })
      add('rect', { x: 0, y: 10, width: 30, height: 10, fill: spec.colors[1] })
      if (spec.cantonCrescent) {
        add('circle', { cx: 6.5, cy: 5.2, r: 2.8, fill: '#FFFFFF' })
        add('circle', { cx: 7.7, cy: 5.2, r: 2.3, fill: spec.colors[0] })
        add('circle', { cx: 9.8, cy: 5.2, r: 1.1, fill: '#FFFFFF' })
      }
      if (spec.leftTri) {
        add('polygon', { points: '0,0 14.5,10 0,20', fill: spec.leftTri })
      }
      break
    }
    case 'thailand': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#A51931' })
      add('rect', { x: 0, y: 3.3, width: 30, height: 13.4, fill: '#FFFFFF' })
      add('rect', { x: 0, y: 6.6, width: 30, height: 6.8, fill: '#2D2A4A' })
      break
    }
    case 'leftBarH3': {
      add('rect', { x: 7, y: 0, width: 23, height: 6.9, fill: spec.colors[0] })
      add('rect', { x: 7, y: 6.6, width: 23, height: 6.9, fill: spec.colors[1] })
      add('rect', { x: 7, y: 13.3, width: 23, height: 6.8, fill: spec.colors[2] })
      add('rect', { x: 0, y: 0, width: 7.5, height: 20, fill: spec.bar })
      break
    }
    case 'oman': {
      add('rect', { x: 0, y: 0, width: 30, height: 6.8, fill: '#FFFFFF' })
      add('rect', { x: 0, y: 6.6, width: 30, height: 6.8, fill: '#DB161B' })
      add('rect', { x: 0, y: 13.3, width: 30, height: 6.7, fill: '#008000' })
      add('rect', { x: 0, y: 0, width: 8.5, height: 20, fill: '#DB161B' })
      add('circle', { cx: 4.2, cy: 4.5, r: 1.5, fill: '#FFFFFF' })
      break
    }
    case 'qatar': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#8A1538' })
      add('polygon', {
        points: '0,0 9,0 11,2 9,4 11,6 9,8 11,10 9,12 11,14 9,16 11,18 9,20 0,20',
        fill: '#FFFFFF',
      })
      break
    }
    case 'chile': {
      add('rect', { x: 0, y: 0, width: 30, height: 10.2, fill: '#FFFFFF' })
      add('rect', { x: 0, y: 10, width: 30, height: 10, fill: '#D52B1E' })
      add('rect', { x: 0, y: 0, width: 10.5, height: 10.2, fill: '#0039A6' })
      add('circle', { cx: 5.2, cy: 5.1, r: 2.1, fill: '#FFFFFF' })
      break
    }
    case 'usa': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#FFFFFF' })
      for (let i = 0; i < 7; i += 2) {
        add('rect', { x: 0, y: (i * 20) / 7, width: 30, height: 20 / 7 + 0.2, fill: '#B22234' })
      }
      add('rect', { x: 0, y: 0, width: 13.5, height: 11.4, fill: '#3C3B6E' })
      for (let rx = 2.6; rx <= 11; rx += 3.8) {
        for (let ry = 2.5; ry <= 9; ry += 3.2) {
          add('circle', { cx: rx, cy: ry, r: 0.75, fill: '#FFFFFF' })
        }
      }
      break
    }
    case 'malaysia': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#FFFFFF' })
      for (let i = 0; i < 7; i += 2) {
        add('rect', { x: 0, y: (i * 20) / 7, width: 30, height: 20 / 7 + 0.2, fill: '#CC0001' })
      }
      add('rect', { x: 0, y: 0, width: 14, height: 11.4, fill: '#010066' })
      add('circle', { cx: 6.2, cy: 5.7, r: 3.1, fill: '#FFCC00' })
      add('circle', { cx: 7.4, cy: 5.7, r: 2.5, fill: '#010066' })
      add('circle', { cx: 9.8, cy: 5.7, r: 1.3, fill: '#FFCC00' })
      break
    }
    case 'greece': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#0D5EAF' })
      for (let i = 1; i < 7; i += 2) {
        add('rect', { x: 0, y: (i * 20) / 7, width: 30, height: 20 / 7 + 0.2, fill: '#FFFFFF' })
      }
      add('rect', { x: 0, y: 0, width: 11.5, height: 11.5, fill: '#0D5EAF' })
      add('rect', { x: 4.5, y: 0, width: 2.5, height: 11.5, fill: '#FFFFFF' })
      add('rect', { x: 0, y: 4.5, width: 11.5, height: 2.5, fill: '#FFFFFF' })
      break
    }
    case 'swiss': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#D52B1E' })
      add('rect', { x: 12.6, y: 4, width: 4.8, height: 12, fill: '#FFFFFF' })
      add('rect', { x: 9, y: 7.6, width: 12, height: 4.8, fill: '#FFFFFF' })
      break
    }
    case 'nordic': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: spec.bg })
      if (spec.fimbriation) {
        add('rect', { x: 7.5, y: 0, width: 5.6, height: 20, fill: spec.fimbriation })
        add('rect', { x: 0, y: 7.2, width: 30, height: 5.6, fill: spec.fimbriation })
      }
      add('rect', { x: 8.8, y: 0, width: 3, height: 20, fill: spec.cross })
      add('rect', { x: 0, y: 8.5, width: 30, height: 3, fill: spec.cross })
      break
    }
    case 'uk': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#012169' })
      add('line', { x1: 0, y1: 0, x2: 30, y2: 20, stroke: '#FFFFFF', 'stroke-width': 3.6 })
      add('line', { x1: 30, y1: 0, x2: 0, y2: 20, stroke: '#FFFFFF', 'stroke-width': 3.6 })
      add('line', { x1: 0, y1: 0, x2: 30, y2: 20, stroke: '#C8102E', 'stroke-width': 1.6 })
      add('line', { x1: 30, y1: 0, x2: 0, y2: 20, stroke: '#C8102E', 'stroke-width': 1.6 })
      add('rect', { x: 12, y: 0, width: 6, height: 20, fill: '#FFFFFF' })
      add('rect', { x: 0, y: 7, width: 30, height: 6, fill: '#FFFFFF' })
      add('rect', { x: 13.2, y: 0, width: 3.6, height: 20, fill: '#C8102E' })
      add('rect', { x: 0, y: 8.2, width: 30, height: 3.6, fill: '#C8102E' })
      break
    }
    case 'georgia': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#FFFFFF' })
      add('rect', { x: 13, y: 0, width: 4, height: 20, fill: '#FF0000' })
      add('rect', { x: 0, y: 8, width: 30, height: 4, fill: '#FF0000' })
      for (const [cx, cy] of [[6.5, 4], [23.5, 4], [6.5, 16], [23.5, 16]]) {
        add('rect', { x: cx - 0.8, y: cy - 2, width: 1.6, height: 4, fill: '#FF0000' })
        add('rect', { x: cx - 2, y: cy - 0.8, width: 4, height: 1.6, fill: '#FF0000' })
      }
      break
    }
    case 'commonwealth': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: spec.bg })
      // Mini Union Jack canton
      add('rect', { x: 0, y: 0, width: 14, height: 10, fill: '#012169' })
      add('line', { x1: 0, y1: 0, x2: 14, y2: 10, stroke: '#FFFFFF', 'stroke-width': 2 })
      add('line', { x1: 14, y1: 0, x2: 0, y2: 10, stroke: '#FFFFFF', 'stroke-width': 2 })
      add('rect', { x: 5.5, y: 0, width: 3, height: 10, fill: '#FFFFFF' })
      add('rect', { x: 0, y: 3.5, width: 14, height: 3, fill: '#FFFFFF' })
      add('rect', { x: 6.1, y: 0, width: 1.8, height: 10, fill: '#C8102E' })
      add('rect', { x: 0, y: 4.1, width: 14, height: 1.8, fill: '#C8102E' })
      // Southern Cross stars
      for (const [cx, cy, r] of [[22, 4.5, 1.3], [26, 9, 1.1], [19, 10, 1.1], [22.5, 15.2, 1.4]]) {
        add('circle', { cx, cy, r, fill: spec.starColor, stroke: '#FFFFFF', 'stroke-width': spec.starColor !== '#FFFFFF' ? 0.45 : 0 })
      }
      break
    }
    case 'japan': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#FFFFFF' })
      add('circle', { cx: 15, cy: 10, r: 5.6, fill: '#BC002D' })
      break
    }
    case 'korea': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#FFFFFF' })
      add('circle', { cx: 15, cy: 10, r: 4.8, fill: '#0047A0' })
      add('path', { d: 'M10.2,10 A4.8,4.8 0 0,1 19.8,10 A2.4,2.4 0 0,1 15,10 A2.4,2.4 0 0,0 10.2,10 Z', fill: '#CD2E3A' })
      for (const [x1, y1, x2, y2] of [[4, 5, 7.5, 2.5], [22.5, 2.5, 26, 5], [4, 15, 7.5, 17.5], [22.5, 17.5, 26, 15]]) {
        add('line', { x1, y1, x2, y2, stroke: '#111111', 'stroke-width': 1.5 })
      }
      break
    }
    case 'vietnam': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#DA251D' })
      add('polygon', { points: '15,4.2 16.5,8.5 21,8.5 17.4,11.2 18.8,15.5 15,12.8 11.2,15.5 12.6,11.2 9,8.5 13.5,8.5', fill: '#FFFF00' })
      break
    }
    case 'china': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#DE2910' })
      add('polygon', { points: '6.5,3.2 7.4,5.8 10.1,5.8 7.9,7.4 8.7,10 6.5,8.4 4.3,10 5.1,7.4 2.9,5.8 5.6,5.8', fill: '#FFDE00' })
      for (const [cx, cy] of [[12, 3], [13.5, 5.2], [13.5, 8], [12, 10.2]]) {
        add('circle', { cx, cy, r: 0.85, fill: '#FFDE00' })
      }
      break
    }
    case 'turkey': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#E30A17' })
      add('circle', { cx: 12.2, cy: 10, r: 4.8, fill: '#FFFFFF' })
      add('circle', { cx: 13.6, cy: 10, r: 3.8, fill: '#E30A17' })
      add('circle', { cx: 18.6, cy: 10, r: 1.5, fill: '#FFFFFF' })
      break
    }
    case 'maldives': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#D21034' })
      add('rect', { x: 4, y: 3.5, width: 22, height: 13, fill: '#007E3A' })
      add('circle', { cx: 16, cy: 10, r: 3.8, fill: '#FFFFFF' })
      add('circle', { cx: 17.5, cy: 10, r: 3.2, fill: '#007E3A' })
      break
    }
    case 'brazil': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#009C3B' })
      add('polygon', { points: '15,2.4 26.8,10 15,17.6 3.2,10', fill: '#FFDF00' })
      add('circle', { cx: 15, cy: 10, r: 4, fill: '#002776' })
      break
    }
    case 'morocco': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#C1272D' })
      add('polygon', { points: '15,5.2 17.8,13.8 10.4,8.5 19.6,8.5 12.2,13.8', fill: 'none', stroke: '#006233', 'stroke-width': 1.2 })
      break
    }
    case 'saudi': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#006C35' })
      add('rect', { x: 7.5, y: 7, width: 15, height: 2.2, rx: 1, fill: '#FFFFFF' })
      add('rect', { x: 7, y: 12.5, width: 16, height: 1.3, rx: 0.6, fill: '#FFFFFF' })
      break
    }
    case 'philippines': {
      add('rect', { x: 0, y: 0, width: 30, height: 10.2, fill: '#0038A8' })
      add('rect', { x: 0, y: 10, width: 30, height: 10, fill: '#CE1126' })
      add('polygon', { points: '0,0 13.5,10 0,20', fill: '#FFFFFF' })
      add('circle', { cx: 4.8, cy: 10, r: 2.2, fill: '#FCD116' })
      break
    }
    case 'srilanka': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#FFBE29' })
      add('rect', { x: 1.5, y: 1.5, width: 4, height: 17, fill: '#00534E' })
      add('rect', { x: 5.5, y: 1.5, width: 4, height: 17, fill: '#EB7400' })
      add('rect', { x: 11, y: 1.5, width: 17.5, height: 17, fill: '#8D153A' })
      add('circle', { cx: 19.8, cy: 10, r: 3.3, fill: '#FFBE29' })
      break
    }
    case 'nepal': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#0F172A' })
      add('polygon', { points: '5,1 22,8.5 11,8.5 24,19 5,19', fill: '#DC143C', stroke: '#003893', 'stroke-width': 1.4 })
      add('circle', { cx: 10.5, cy: 14.5, r: 1.8, fill: '#FFFFFF' })
      break
    }
    case 'bhutan': {
      add('polygon', { points: '0,0 30,0 0,20', fill: '#FFCC33' })
      add('polygon', { points: '30,0 30,20 0,20', fill: '#FF4E12' })
      add('circle', { cx: 15, cy: 10, r: 3.2, fill: '#FFFFFF' })
      break
    }
    case 'kenya': {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#FFFFFF' })
      add('rect', { x: 0, y: 0, width: 30, height: 5.8, fill: '#111111' })
      add('rect', { x: 0, y: 7.1, width: 30, height: 5.8, fill: '#BB0000' })
      add('rect', { x: 0, y: 14.2, width: 30, height: 5.8, fill: '#006600' })
      add('ellipse', { cx: 15, cy: 10, rx: 2.5, ry: 4.5, fill: '#BB0000', stroke: '#FFFFFF', 'stroke-width': 0.7 })
      break
    }
    case 'southafrica': {
      add('rect', { x: 0, y: 0, width: 30, height: 10, fill: '#E03C31' })
      add('rect', { x: 0, y: 10, width: 30, height: 10, fill: '#001489' })
      add('polygon', { points: '0,0 14,10 0,20', fill: '#111111', stroke: '#FFB81C', 'stroke-width': 1.4 })
      add('path', { d: 'M0,2.5 L12,10 L0,17.5 M11.5,10 L30,10', stroke: '#007749', 'stroke-width': 3.8, fill: 'none' })
      break
    }
    case 'portugal': {
      add('rect', { x: 0, y: 0, width: 12, height: 20, fill: '#006600' })
      add('rect', { x: 12, y: 0, width: 18, height: 20, fill: '#FF0000' })
      add('circle', { cx: 12, cy: 10, r: 3.6, fill: '#FFCC00' })
      break
    }
    default: {
      add('rect', { x: 0, y: 0, width: 30, height: 20, fill: '#0284C7' })
      add('circle', { cx: 15, cy: 10, r: 6.5, fill: '#38BDF8', stroke: '#FFFFFF', 'stroke-width': 1 })
      add('ellipse', { cx: 15, cy: 10, rx: 3.2, ry: 6.5, fill: 'none', stroke: '#FFFFFF', 'stroke-width': 0.8 })
      add('line', { x1: 8.5, y1: 10, x2: 21.5, y2: 10, stroke: '#FFFFFF', 'stroke-width': 0.8 })
      break
    }
  }

  return svg
}
