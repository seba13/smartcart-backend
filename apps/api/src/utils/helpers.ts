/**
 * Normaliza un string: minúsculas, sin tildes, sin caracteres especiales
 */
export function normalize(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .trim()
}

/**
 * Distancia de Levenshtein entre dos strings
 */
function levenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  )
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1])
    }
  }
  return dp[m][n]
}

/**
 * Retorna true si `query` tiene una coincidencia difusa aceptable con `target`
 * Umbral: ratio de similitud >= threshold (0-1)
 */
export function fuzzyMatch(query: string, target: string, threshold = 0.7): boolean {
  const a = normalize(query)
  const b = normalize(target)
  if (b.includes(a) || a.includes(b)) return true
  const maxLen = Math.max(a.length, b.length)
  if (maxLen === 0) return true
  const dist = levenshtein(a, b)
  return (maxLen - dist) / maxLen >= threshold
}

/**
 * Genera un slug URL-friendly desde cualquier string
 */
export function slugify(str: string): string {
  return normalize(str).replace(/\s+/g, '-')
}

/**
 * Fórmula de Haversine: distancia en km entre dos coordenadas
 */
export function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}
