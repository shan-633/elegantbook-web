// FNV-1a 32-bit hash, returned as hex. Cheap and good enough to key the
// rendered-block cache on a block's raw source text.
export function hashString(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    // h *= 16777619 (FNV prime) with 32-bit overflow
    h = Math.imul(h, 0x01000193);
  }
  // >>> 0 forces unsigned 32-bit
  return (h >>> 0).toString(16);
}
