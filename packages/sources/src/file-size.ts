/** What a server says about the size of a file, if that can be one. A file can do without. */
export const toBytes = (size: unknown) =>
  typeof size === "number" && Number.isSafeInteger(size) && size > 0 ? { bytes: size } : {};
