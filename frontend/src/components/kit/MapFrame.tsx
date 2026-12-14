// PISÉ kit — a map set into the page (tool pages). Risk pages use <Stage>, where the map is the page.
import type { CSSProperties, ReactNode } from 'react'

export function MapFrame({ height = 480, children, caption, style }: { height?: number | string; children: ReactNode; caption?: ReactNode; style?: CSSProperties }) {
  return (
    <figure className="map-figure">
      <div className="map-frame" style={{ height, ...style }}>{children}</div>
      {caption && <figcaption className="map-caption">{caption}</figcaption>}
    </figure>
  )
}
