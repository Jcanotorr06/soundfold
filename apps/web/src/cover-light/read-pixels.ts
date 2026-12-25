import { COVER_SAMPLE, type CoverPixels } from "@soundfold/design";

export async function readPixels(address: string): Promise<CoverPixels> {
  const image = new Image();
  // Without this, a browser shows a cover from another server but never lets us read its pixels.
  image.crossOrigin = "anonymous";
  image.src = address;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = COVER_SAMPLE;
  canvas.height = COVER_SAMPLE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser has no canvas.");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, COVER_SAMPLE, COVER_SAMPLE);
  return context.getImageData(0, 0, COVER_SAMPLE, COVER_SAMPLE);
}
