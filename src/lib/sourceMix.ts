/**
 * Mixes source results round-robin so one large source cannot monopolize the
 * final lead limit. Buckets are ordered by product value (verified web data,
 * mapped offline points, broad registry candidates).
 */
export function interleaveLeadSources<T>(buckets: readonly (readonly T[])[]): T[] {
  const result: T[] = []
  const maxLength = Math.max(0, ...buckets.map(bucket => bucket.length))
  for (let index = 0; index < maxLength; index++) {
    for (const bucket of buckets) {
      if (index < bucket.length) result.push(bucket[index])
    }
  }
  return result
}
