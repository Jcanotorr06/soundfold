import { COVER_SAMPLE, type CoverPixels } from "@soundfold/design";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { decode } from "fast-png";

/** Android shrinks the cover into a small file, and gives its address. */
async function shrink(address: string) {
  // Twice the size at first, so that a tall cover isn't stretched from fewer pixels than it needs.
  const most = COVER_SAMPLE * 2;
  const job = ImageManipulator.manipulate(address, { maxWidth: most, maxHeight: most });
  try {
    const image = await job.resize({ width: COVER_SAMPLE, height: COVER_SAMPLE }).renderAsync();
    try {
      return (await image.saveAsync({ format: SaveFormat.PNG })).uri;
    } finally {
      image.release();
    }
  } finally {
    job.release();
  }
}

export async function readPixels(address: string): Promise<CoverPixels> {
  const file = new File(await shrink(address));
  try {
    const { width, height, channels, data } = decode(await file.bytes());
    if (channels === 4) return { width, height, data };
    // Android leaves opacity out of the file when the cover has none.
    const opaque = new Uint8Array(width * height * 4).fill(255);
    for (let pixel = 0; pixel < width * height; pixel++) {
      opaque.set(data.subarray(pixel * channels, pixel * channels + 3), pixel * 4);
    }
    return { width, height, data: opaque };
  } finally {
    file.delete();
  }
}
