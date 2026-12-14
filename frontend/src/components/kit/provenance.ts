// PISÉ kit — provenance vocabulary.
export const PROV: Record<string, { en: string; fr: string; title: string }> = {
  observed: { en: 'Observed', fr: 'Observé', title: 'Published by the source as an observation or historical record' },
  derived: { en: 'Derived', fr: 'Dérivé', title: 'Deterministic transformation of observed data (index, indicator, mask)' },
  model: { en: 'Estimated', fr: 'Estimé', title: 'Output of a statistical / ML model — an estimate, not an observation' },
  synthetic: { en: 'Synthetic', fr: 'Synthétique', title: 'Generated for demonstration — not real data' },
}

export function relTime(d: Date, fr: boolean) {
  const h = (Date.now() - d.getTime()) / 3.6e6
  if (!Number.isFinite(h) || h < 0) return null
  if (h < 1) return fr ? 'il y a < 1 h' : '< 1 h ago'
  if (h < 48) return fr ? `il y a ${Math.round(h)} h` : `${Math.round(h)} h ago`
  const days = Math.round(h / 24)
  if (days < 60) return fr ? `il y a ${days} j` : `${days} d ago`
  return null
}
