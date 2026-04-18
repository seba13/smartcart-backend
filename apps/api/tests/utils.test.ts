import { normalize, fuzzyMatch, slugify, haversine } from '../src/utils/helpers'

describe('normalize', () => {
  it('removes accents and lowercases', () => {
    expect(normalize('Leché Descremáda')).toBe('leche descremada')
  })
  it('removes special characters', () => {
    expect(normalize('Arroz!!! (500g)')).toBe('arroz 500g')
  })
})

describe('fuzzyMatch', () => {
  it('matches exact strings', () => {
    expect(fuzzyMatch('arroz', 'arroz')).toBe(true)
  })
  it('matches with substring', () => {
    expect(fuzzyMatch('leche', 'leche entera 1L')).toBe(true)
  })
  it('rejects completely different strings', () => {
    expect(fuzzyMatch('arroz', 'jabón líquido')).toBe(false)
  })
  it('matches with minor typo', () => {
    expect(fuzzyMatch('arros', 'arroz')).toBe(true)
  })
})

describe('slugify', () => {
  it('creates url-safe slugs', () => {
    expect(slugify('Leche Entera 1L')).toBe('leche-entera-1l')
  })
  it('handles accents', () => {
    expect(slugify('Jamón Serrano')).toBe('jamon-serrano')
  })
})

describe('haversine', () => {
  it('returns ~0 for same coordinates', () => {
    const d = haversine(-33.04, -71.45, -33.04, -71.45)
    expect(d).toBeCloseTo(0, 2)
  })
  it('calculates distance between Quilpué and Viña del Mar', () => {
    const d = haversine(-33.0458, -71.4533, -33.0245, -71.5518)
    expect(d).toBeGreaterThan(5)
    expect(d).toBeLessThan(20)
  })
})
