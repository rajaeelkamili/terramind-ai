import { describe, expect, it } from 'vitest'
import { rankOf } from '../src/features/region/rank'

describe('rankOf', () => {
  const spi = { a: -1.2, b: 0.4, c: null, d: -0.1 }
  it('ranks driest first (ascending) and counts only regions with a value', () => {
    expect(rankOf(spi, 'a', false)).toEqual({ rank: 1, of: 3 })
    expect(rankOf(spi, 'b', false)).toEqual({ rank: 3, of: 3 })
  })
  it('ranks largest first when descending', () => {
    expect(rankOf({ x: 71, y: 23, z: 0 }, 'y', true)).toEqual({ rank: 2, of: 3 })
  })
  it('does not rank a region without a value', () => {
    expect(rankOf(spi, 'c', false)).toBeNull()
    expect(rankOf(spi, 'missing', false)).toBeNull()
  })
})
