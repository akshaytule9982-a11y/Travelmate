import { getFlagSpec } from '../lib/countryFlags'

export default function CountryFlag({
  code,
  name,
  width = 18,
  height = 13,
  className = '',
}: {
  code?: string
  name?: string
  width?: number
  height?: number
  className?: string
}) {
  const spec = getFlagSpec(code || name)

  return (
    <svg
      viewBox="0 0 30 20"
      width={width}
      height={height}
      aria-label={name ? `${name} flag` : 'Country flag'}
      className={`inline-block shrink-0 rounded-[2.5px] overflow-hidden ring-1 ring-white/35 ${className}`}
    >
      {spec.kind === 'h3' && (() => {
        const [r0, r1, r2] = spec.ratios || [1, 1, 1]
        const total = r0 + r1 + r2
        const h0 = (r0 / total) * 20
        const h1 = (r1 / total) * 20
        const h2 = 20 - h0 - h1
        return (
          <>
            <rect x={0} y={0} width={30} height={h0 + 0.3} fill={spec.colors[0]} />
            <rect x={0} y={h0} width={30} height={h1 + 0.3} fill={spec.colors[1]} />
            <rect x={0} y={h0 + h1} width={30} height={h2 + 0.3} fill={spec.colors[2]} />
            {spec.centerStroke && (
              <>
                <circle cx={15} cy={10} r={2.5} fill="none" stroke={spec.centerStroke} strokeWidth={0.9} />
                <circle cx={15} cy={10} r={0.7} fill={spec.centerStroke} />
              </>
            )}
            {spec.centerDot && <circle cx={15} cy={10} r={2.1} fill={spec.centerDot} />}
            {spec.crestLeft && <rect x={7.5} y={7.5} width={3.2} height={5} rx={0.8} fill={spec.crestLeft} />}
          </>
        )
      })()}

      {spec.kind === 'v3' && (() => {
        const [r0, r1, r2] = spec.ratios || [1, 1, 1]
        const total = r0 + r1 + r2
        const w0 = (r0 / total) * 30
        const w1 = (r1 / total) * 30
        const w2 = 30 - w0 - w1
        return (
          <>
            <rect x={0} y={0} width={w0 + 0.3} height={20} fill={spec.colors[0]} />
            <rect x={w0} y={0} width={w1 + 0.3} height={20} fill={spec.colors[1]} />
            <rect x={w0 + w1} y={0} width={w2 + 0.3} height={20} fill={spec.colors[2]} />
            {spec.centerMaple && (
              <polygon
                points="15,4.2 16.4,7.8 19.6,7.2 17.8,10.2 19.6,12 15.8,12 15.6,15.8 14.4,15.8 14.2,12 10.4,12 12.2,10.2 10.4,7.2 13.6,7.8"
                fill="#FF0000"
              />
            )}
            {spec.centerDot && <circle cx={15} cy={10} r={2.3} fill={spec.centerDot} />}
          </>
        )
      })()}

      {spec.kind === 'h2' && (
        <>
          <rect x={0} y={0} width={30} height={10.2} fill={spec.colors[0]} />
          <rect x={0} y={10} width={30} height={10} fill={spec.colors[1]} />
          {spec.cantonCrescent && (
            <>
              <circle cx={6.5} cy={5.2} r={2.8} fill="#FFFFFF" />
              <circle cx={7.7} cy={5.2} r={2.3} fill={spec.colors[0]} />
              <circle cx={9.8} cy={5.2} r={1.1} fill="#FFFFFF" />
            </>
          )}
          {spec.leftTri && <polygon points="0,0 14.5,10 0,20" fill={spec.leftTri} />}
        </>
      )}

      {spec.kind === 'thailand' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#A51931" />
          <rect x={0} y={3.3} width={30} height={13.4} fill="#FFFFFF" />
          <rect x={0} y={6.6} width={30} height={6.8} fill="#2D2A4A" />
        </>
      )}

      {spec.kind === 'leftBarH3' && (
        <>
          <rect x={7} y={0} width={23} height={6.9} fill={spec.colors[0]} />
          <rect x={7} y={6.6} width={23} height={6.9} fill={spec.colors[1]} />
          <rect x={7} y={13.3} width={23} height={6.8} fill={spec.colors[2]} />
          <rect x={0} y={0} width={7.5} height={20} fill={spec.bar} />
        </>
      )}

      {spec.kind === 'oman' && (
        <>
          <rect x={0} y={0} width={30} height={6.8} fill="#FFFFFF" />
          <rect x={0} y={6.6} width={30} height={6.8} fill="#DB161B" />
          <rect x={0} y={13.3} width={30} height={6.7} fill="#008000" />
          <rect x={0} y={0} width={8.5} height={20} fill="#DB161B" />
          <circle cx={4.2} cy={4.5} r={1.5} fill="#FFFFFF" />
        </>
      )}

      {spec.kind === 'qatar' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#8A1538" />
          <polygon points="0,0 9,0 11,2 9,4 11,6 9,8 11,10 9,12 11,14 9,16 11,18 9,20 0,20" fill="#FFFFFF" />
        </>
      )}

      {spec.kind === 'chile' && (
        <>
          <rect x={0} y={0} width={30} height={10.2} fill="#FFFFFF" />
          <rect x={0} y={10} width={30} height={10} fill="#D52B1E" />
          <rect x={0} y={0} width={10.5} height={10.2} fill="#0039A6" />
          <circle cx={5.2} cy={5.1} r={2.1} fill="#FFFFFF" />
        </>
      )}

      {spec.kind === 'usa' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#FFFFFF" />
          {[0, 2, 4, 6].map((i) => (
            <rect key={i} x={0} y={(i * 20) / 7} width={30} height={20 / 7 + 0.2} fill="#B22234" />
          ))}
          <rect x={0} y={0} width={13.5} height={11.4} fill="#3C3B6E" />
          {[2.6, 6.4, 10.2].map((rx) =>
            [2.5, 5.7, 8.9].map((ry) => (
              <circle key={`${rx}-${ry}`} cx={rx} cy={ry} r={0.75} fill="#FFFFFF" />
            ))
          )}
        </>
      )}

      {spec.kind === 'malaysia' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#FFFFFF" />
          {[0, 2, 4, 6].map((i) => (
            <rect key={i} x={0} y={(i * 20) / 7} width={30} height={20 / 7 + 0.2} fill="#CC0001" />
          ))}
          <rect x={0} y={0} width={14} height={11.4} fill="#010066" />
          <circle cx={6.2} cy={5.7} r={3.1} fill="#FFCC00" />
          <circle cx={7.4} cy={5.7} r={2.5} fill="#010066" />
          <circle cx={9.8} cy={5.7} r={1.3} fill="#FFCC00" />
        </>
      )}

      {spec.kind === 'greece' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#0D5EAF" />
          {[1, 3, 5].map((i) => (
            <rect key={i} x={0} y={(i * 20) / 7} width={30} height={20 / 7 + 0.2} fill="#FFFFFF" />
          ))}
          <rect x={0} y={0} width={11.5} height={11.5} fill="#0D5EAF" />
          <rect x={4.5} y={0} width={2.5} height={11.5} fill="#FFFFFF" />
          <rect x={0} y={4.5} width={11.5} height={2.5} fill="#FFFFFF" />
        </>
      )}

      {spec.kind === 'swiss' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#D52B1E" />
          <rect x={12.6} y={4} width={4.8} height={12} fill="#FFFFFF" />
          <rect x={9} y={7.6} width={12} height={4.8} fill="#FFFFFF" />
        </>
      )}

      {spec.kind === 'nordic' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill={spec.bg} />
          {spec.fimbriation && (
            <>
              <rect x={7.5} y={0} width={5.6} height={20} fill={spec.fimbriation} />
              <rect x={0} y={7.2} width={30} height={5.6} fill={spec.fimbriation} />
            </>
          )}
          <rect x={8.8} y={0} width={3} height={20} fill={spec.cross} />
          <rect x={0} y={8.5} width={30} height={3} fill={spec.cross} />
        </>
      )}

      {spec.kind === 'uk' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#012169" />
          <line x1={0} y1={0} x2={30} y2={20} stroke="#FFFFFF" strokeWidth={3.6} />
          <line x1={30} y1={0} x2={0} y2={20} stroke="#FFFFFF" strokeWidth={3.6} />
          <line x1={0} y1={0} x2={30} y2={20} stroke="#C8102E" strokeWidth={1.6} />
          <line x1={30} y1={0} x2={0} y2={20} stroke="#C8102E" strokeWidth={1.6} />
          <rect x={12} y={0} width={6} height={20} fill="#FFFFFF" />
          <rect x={0} y={7} width={30} height={6} fill="#FFFFFF" />
          <rect x={13.2} y={0} width={3.6} height={20} fill="#C8102E" />
          <rect x={0} y={8.2} width={30} height={3.6} fill="#C8102E" />
        </>
      )}

      {spec.kind === 'georgia' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#FFFFFF" />
          <rect x={13} y={0} width={4} height={20} fill="#FF0000" />
          <rect x={0} y={8} width={30} height={4} fill="#FF0000" />
          {[
            [6.5, 4],
            [23.5, 4],
            [6.5, 16],
            [23.5, 16],
          ].map(([cx, cy], idx) => (
            <g key={idx}>
              <rect x={cx - 0.8} y={cy - 2} width={1.6} height={4} fill="#FF0000" />
              <rect x={cx - 2} y={cy - 0.8} width={4} height={1.6} fill="#FF0000" />
            </g>
          ))}
        </>
      )}

      {spec.kind === 'commonwealth' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill={spec.bg} />
          <rect x={0} y={0} width={14} height={10} fill="#012169" />
          <line x1={0} y1={0} x2={14} y2={10} stroke="#FFFFFF" strokeWidth={2} />
          <line x1={14} y1={0} x2={0} y2={10} stroke="#FFFFFF" strokeWidth={2} />
          <rect x={5.5} y={0} width={3} height={10} fill="#FFFFFF" />
          <rect x={0} y={3.5} width={14} height={3} fill="#FFFFFF" />
          <rect x={6.1} y={0} width={1.8} height={10} fill="#C8102E" />
          <rect x={0} y={4.1} width={14} height={1.8} fill="#C8102E" />
          {[
            [22, 4.5, 1.3],
            [26, 9, 1.1],
            [19, 10, 1.1],
            [22.5, 15.2, 1.4],
          ].map(([cx, cy, r], idx) => (
            <circle
              key={idx}
              cx={cx}
              cy={cy}
              r={r}
              fill={spec.starColor}
              stroke="#FFFFFF"
              strokeWidth={spec.starColor !== '#FFFFFF' ? 0.45 : 0}
            />
          ))}
        </>
      )}

      {spec.kind === 'japan' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#FFFFFF" />
          <circle cx={15} cy={10} r={5.6} fill="#BC002D" />
        </>
      )}

      {spec.kind === 'korea' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#FFFFFF" />
          <circle cx={15} cy={10} r={4.8} fill="#0047A0" />
          <path d="M10.2,10 A4.8,4.8 0 0,1 19.8,10 A2.4,2.4 0 0,1 15,10 A2.4,2.4 0 0,0 10.2,10 Z" fill="#CD2E3A" />
          {[
            [4, 5, 7.5, 2.5],
            [22.5, 2.5, 26, 5],
            [4, 15, 7.5, 17.5],
            [22.5, 17.5, 26, 15],
          ].map(([x1, y1, x2, y2], idx) => (
            <line key={idx} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#111111" strokeWidth={1.5} />
          ))}
        </>
      )}

      {spec.kind === 'vietnam' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#DA251D" />
          <polygon points="15,4.2 16.5,8.5 21,8.5 17.4,11.2 18.8,15.5 15,12.8 11.2,15.5 12.6,11.2 9,8.5 13.5,8.5" fill="#FFFF00" />
        </>
      )}

      {spec.kind === 'china' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#DE2910" />
          <polygon points="6.5,3.2 7.4,5.8 10.1,5.8 7.9,7.4 8.7,10 6.5,8.4 4.3,10 5.1,7.4 2.9,5.8 5.6,5.8" fill="#FFDE00" />
          {[
            [12, 3],
            [13.5, 5.2],
            [13.5, 8],
            [12, 10.2],
          ].map(([cx, cy], idx) => (
            <circle key={idx} cx={cx} cy={cy} r={0.85} fill="#FFDE00" />
          ))}
        </>
      )}

      {spec.kind === 'turkey' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#E30A17" />
          <circle cx={12.2} cy={10} r={4.8} fill="#FFFFFF" />
          <circle cx={13.6} cy={10} r={3.8} fill="#E30A17" />
          <circle cx={18.6} cy={10} r={1.5} fill="#FFFFFF" />
        </>
      )}

      {spec.kind === 'maldives' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#D21034" />
          <rect x={4} y={3.5} width={22} height={13} fill="#007E3A" />
          <circle cx={16} cy={10} r={3.8} fill="#FFFFFF" />
          <circle cx={17.5} cy={10} r={3.2} fill="#007E3A" />
        </>
      )}

      {spec.kind === 'brazil' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#009C3B" />
          <polygon points="15,2.4 26.8,10 15,17.6 3.2,10" fill="#FFDF00" />
          <circle cx={15} cy={10} r={4} fill="#002776" />
        </>
      )}

      {spec.kind === 'morocco' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#C1272D" />
          <polygon points="15,5.2 17.8,13.8 10.4,8.5 19.6,8.5 12.2,13.8" fill="none" stroke="#006233" strokeWidth={1.2} />
        </>
      )}

      {spec.kind === 'saudi' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#006C35" />
          <rect x={7.5} y={7} width={15} height={2.2} rx={1} fill="#FFFFFF" />
          <rect x={7} y={12.5} width={16} height={1.3} rx={0.6} fill="#FFFFFF" />
        </>
      )}

      {spec.kind === 'philippines' && (
        <>
          <rect x={0} y={0} width={30} height={10.2} fill="#0038A8" />
          <rect x={0} y={10} width={30} height={10} fill="#CE1126" />
          <polygon points="0,0 13.5,10 0,20" fill="#FFFFFF" />
          <circle cx={4.8} cy={10} r={2.2} fill="#FCD116" />
        </>
      )}

      {spec.kind === 'srilanka' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#FFBE29" />
          <rect x={1.5} y={1.5} width={4} height={17} fill="#00534E" />
          <rect x={5.5} y={1.5} width={4} height={17} fill="#EB7400" />
          <rect x={11} y={1.5} width={17.5} height={17} fill="#8D153A" />
          <circle cx={19.8} cy={10} r={3.3} fill="#FFBE29" />
        </>
      )}

      {spec.kind === 'nepal' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#0F172A" />
          <polygon points="5,1 22,8.5 11,8.5 24,19 5,19" fill="#DC143C" stroke="#003893" strokeWidth={1.4} />
          <circle cx={10.5} cy={14.5} r={1.8} fill="#FFFFFF" />
        </>
      )}

      {spec.kind === 'bhutan' && (
        <>
          <polygon points="0,0 30,0 0,20" fill="#FFCC33" />
          <polygon points="30,0 30,20 0,20" fill="#FF4E12" />
          <circle cx={15} cy={10} r={3.2} fill="#FFFFFF" />
        </>
      )}

      {spec.kind === 'kenya' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#FFFFFF" />
          <rect x={0} y={0} width={30} height={5.8} fill="#111111" />
          <rect x={0} y={7.1} width={30} height={5.8} fill="#BB0000" />
          <rect x={0} y={14.2} width={30} height={5.8} fill="#006600" />
          <ellipse cx={15} cy={10} rx={2.5} ry={4.5} fill="#BB0000" stroke="#FFFFFF" strokeWidth={0.7} />
        </>
      )}

      {spec.kind === 'southafrica' && (
        <>
          <rect x={0} y={0} width={30} height={10} fill="#E03C31" />
          <rect x={0} y={10} width={30} height={10} fill="#001489" />
          <polygon points="0,0 14,10 0,20" fill="#111111" stroke="#FFB81C" strokeWidth={1.4} />
          <path d="M0,2.5 L12,10 L0,17.5 M11.5,10 L30,10" stroke="#007749" strokeWidth={3.8} fill="none" />
        </>
      )}

      {spec.kind === 'portugal' && (
        <>
          <rect x={0} y={0} width={12} height={20} fill="#006600" />
          <rect x={12} y={0} width={18} height={20} fill="#FF0000" />
          <circle cx={12} cy={10} r={3.6} fill="#FFCC00" />
        </>
      )}

      {spec.kind === 'globe' && (
        <>
          <rect x={0} y={0} width={30} height={20} fill="#0284C7" />
          <circle cx={15} cy={10} r={6.5} fill="#38BDF8" stroke="#FFFFFF" strokeWidth={1} />
          <ellipse cx={15} cy={10} rx={3.2} ry={6.5} fill="none" stroke="#FFFFFF" strokeWidth={0.8} />
          <line x1={8.5} y1={10} x2={21.5} y2={10} stroke="#FFFFFF" strokeWidth={0.8} />
        </>
      )}
    </svg>
  )
}
