// Flat, layered landscapes — one per hazard — drawn in the hazard's pop pastels. Decorative only (aria-hidden):
// they carry no data. Light motion (water, flame, heat shimmer, leaves) lives in CSS and stops under reduced motion.
import type { Hazard } from '../../theme/tokens'

export function Scene({ hazard, className }: { hazard: Hazard; className?: string }) {
  return (
    <svg className={`scene scene-${hazard}${className ? ' ' + className : ''}`} viewBox="0 0 320 200" preserveAspectRatio="xMidYMax slice" aria-hidden focusable="false">
      {hazard === 'flood' && <>
        <rect width="320" height="200" fill="var(--flood-wash)" />
        <g className="sc-rain" stroke="var(--flood)" strokeWidth="2" strokeLinecap="round" opacity=".55">
          {[30, 70, 110, 150, 190, 230, 270, 300].map((x, i) => <line key={x} x1={x} y1={18 + (i % 3) * 14} x2={x - 6} y2={34 + (i % 3) * 14} />)}
        </g>
        <path d="M0 120 L60 70 L110 108 L170 52 L240 112 L290 82 L320 100 V200 H0Z" fill="var(--plaster-hi)" />
        <path d="M0 132 L70 96 L130 128 L200 92 L320 130 V200 H0Z" fill="var(--flood-mark)" opacity=".35" />
        <g className="sc-waves">
          <path d="M-40 150 q20 -10 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 V200 H-40Z" fill="var(--flood-mark)" />
          <path d="M-40 168 q20 -9 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 V200 H-40Z" fill="var(--flood)" />
        </g>
      </>}
      {hazard === 'fire' && <>
        <rect width="320" height="200" fill="var(--fire-wash)" />
        <circle cx="250" cy="52" r="26" fill="var(--drought-wash)" />
        <path d="M0 140 L80 66 L140 118 L200 74 L320 150 V200 H0Z" fill="var(--plaster-hi)" />
        <path d="M0 160 L60 128 L150 150 L230 120 L320 160 V200 H0Z" fill="var(--fire-mark)" opacity=".3" />
        <g className="sc-flames">
          {[[96, 150, 1], [128, 158, .8], [190, 146, 1.15], [222, 156, .75]].map(([x, y, k], i) => (
            <g key={i} transform={`translate(${x} ${y}) scale(${k})`}>
              <path className="sc-flame" d="M0 0 C-14 -12 -10 -30 0 -46 C4 -32 14 -28 12 -12 C11 -4 6 0 0 0Z" fill="var(--fire-mark)" />
              <path className="sc-flame sc-flame-b" d="M0 0 C-7 -6 -6 -16 0 -24 C3 -16 8 -14 6 -6 C5 -2 3 0 0 0Z" fill="var(--drought-mark)" />
            </g>
          ))}
        </g>
        <rect y="176" width="320" height="24" fill="var(--fire)" />
      </>}
      {hazard === 'drought' && <>
        <rect width="320" height="200" fill="var(--drought-wash)" />
        <g className="sc-sun" style={{ transformOrigin: '160px 78px' }}>
          {Array.from({ length: 12 }, (_, i) => <rect key={i} x="157" y="16" width="6" height="18" rx="3" fill="var(--drought-mark)" transform={`rotate(${i * 30} 160 78)`} />)}
        </g>
        <circle cx="160" cy="78" r="32" fill="var(--drought-mark)" />
        <path className="sc-haze" d="M0 128 Q80 100 160 126 T320 120 V200 H0Z" fill="var(--plaster-hi)" />
        <path d="M0 150 Q100 128 200 150 T320 146 V200 H0Z" fill="var(--drought-mark)" opacity=".45" />
        <path d="M0 172 H320 V200 H0Z" fill="var(--drought)" opacity=".85" />
        <g stroke="var(--drought-wash)" strokeWidth="2" fill="none" strokeLinecap="round">
          <path d="M40 180 l14 8 l10 -5 l12 9" /><path d="M150 178 l-8 10 l12 4" /><path d="M240 182 l16 6 l6 -6 l14 8" />
        </g>
      </>}
      {hazard === 'land' && <>
        <rect width="320" height="200" fill="var(--land-wash)" />
        <path d="M0 104 Q90 70 180 98 T320 86 V200 H0Z" fill="var(--plaster-hi)" />
        <path d="M0 132 Q100 108 200 130 T320 120 V200 H0Z" fill="var(--land-mark)" opacity=".45" />
        <path d="M0 156 Q110 136 210 156 T320 150 V200 H0Z" fill="var(--land-mark)" opacity=".75" />
        <path d="M0 178 Q120 164 220 178 T320 174 V200 H0Z" fill="var(--land)" />
        <g className="sc-tree" style={{ transformOrigin: '236px 132px' }}>
          <rect x="232" y="104" width="8" height="30" rx="3" fill="var(--land)" />
          <ellipse cx="236" cy="96" rx="32" ry="18" fill="var(--land)" />
          <ellipse cx="222" cy="88" rx="16" ry="11" fill="var(--land-mark)" />
        </g>
        <g fill="var(--land)">{[50, 74, 98, 122].map((x) => <circle key={x} cx={x} cy={150 - (x - 50) * 0.08} r="5" />)}</g>
      </>}
    </svg>
  )
}
