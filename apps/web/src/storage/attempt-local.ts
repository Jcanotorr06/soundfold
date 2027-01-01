/** Uses localStorage, and gives nothing where the browser refuses it, which throws. */
export function attemptLocal<A>(work: () => A) {
  try {
    return work();
  } catch {
    return undefined;
  }
}
