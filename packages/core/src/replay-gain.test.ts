import { expect, it } from "@effect/vitest";

import { replayGainDb } from "./replay-gain.ts";

const track = {
  id: "track",
  title: "Track",
  artist: "Artist",
  artistIds: [],
  albumId: "album",
  durationSeconds: 60,
};
const measured = { ...track, trackGainDb: 3, trackPeak: 0.5, albumGainDb: -2, albumPeak: 0.9 };

it("uses the album's value only while the album plays in order", () => {
  expect(replayGainDb(measured, true)).toBe(-2);
  expect(replayGainDb(measured, false)).toBe(3);
});

it("uses the value there is, and plays a Track without values unchanged", () => {
  expect(replayGainDb({ ...track, trackGainDb: -4 }, true)).toBe(-4);
  expect(replayGainDb({ ...track, albumGainDb: -5 }, false)).toBe(-5);
  expect(replayGainDb(track, true)).toBe(0);
});

it("never makes a Track louder than its peak allows", () => {
  expect(replayGainDb({ ...measured, trackGainDb: 12 }, false)).toBeCloseTo(6.02, 2);
  expect(replayGainDb({ ...track, trackGainDb: 6 }, false)).toBe(0);
  // Some lossy recordings go over the top by themselves.
  expect(replayGainDb({ ...track, trackGainDb: 0, trackPeak: 1.2 }, false)).toBeCloseTo(-1.58, 2);
});
