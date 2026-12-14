// Motion — data-driven only (RISO): count-ups on values that change, the SPI time cursor, the readings band.
// Nothing is generated, interpolated into the data, or shown that the API did not return.
// With prefers-reduced-motion, numbers render final and nothing scrolls.

export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export const NUM = /^([−+-]?)(\d{1,3}(?:[,\u202f ]\d{3})+|\d+)(?:\.(\d+))?$/

/** True when a displayed string is a plain number we can count up to without changing its meaning. */
export const isCountable = (s: string) => NUM.test(s.trim())
