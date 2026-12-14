// PISÉ kit — a titled block of content inside a chapter or a dossier page.
import clsx from 'clsx'
import type { CSSProperties, ReactNode } from 'react'

export function Block({ title, note, tools, foot, children, className, id, style }: {
  title?: ReactNode; note?: ReactNode; tools?: ReactNode; foot?: ReactNode; children?: ReactNode; className?: string; id?: string; style?: CSSProperties
}) {
  return (
    <section className={clsx('block', className)} id={id} style={style}>
      {(title || tools) && (
        <header className="block-head">
          <div>{title && <h3>{title}</h3>}{note && <p>{note}</p>}</div>
          {tools && <div className="block-tools">{tools}</div>}
        </header>
      )}
      <div className="block-body">{children}</div>
      {foot && <footer className="block-foot">{foot}</footer>}
    </section>
  )
}
