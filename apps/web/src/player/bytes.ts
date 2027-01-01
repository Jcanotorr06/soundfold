export type Bytes = Uint8Array<ArrayBuffer>;

export function joinBytes(parts: ReadonlyArray<Bytes | ReadonlyArray<number>>): Bytes {
  const [first] = parts;
  if (parts.length === 1 && first instanceof Uint8Array) return first;
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}
