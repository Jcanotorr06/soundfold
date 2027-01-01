import {
  type AudioCapabilities,
  HLS,
  type PlaybackFile,
  type PlaybackMedia,
  type SourceEffect,
  type SpokenMedia,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { type Ask, decode } from "./audiobookshelf-lists.ts";

const CONVERTED = 2;

const Session = Schema.Struct({
  id: Schema.NonEmptyString,
  playMethod: Schema.Int,
  duration: Schema.Finite,
  audioTracks: Schema.NonEmptyArray(
    Schema.Struct({
      // Episodes from old versions of the server have none.
      index: Schema.optionalKey(Schema.NullOr(Schema.Int)),
      duration: Schema.Finite,
      mimeType: Schema.optionalKey(Schema.NullOr(Schema.String)),
      codec: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
});

/**
 * Opens a session for a Book or an Episode, whose audio then needs no sign-in, so an address holds none.
 * It lasts longer than an access token does, which would end in the middle of a Book.
 */
export function resolveSpoken(
  ask: Ask,
  /** Where the server is, and what it knows this install by. */
  device: SourceEffect<{ readonly address: string; readonly deviceId: string }>,
) {
  // The server ends the session that a device had when it opens another. The next Episode is opened while
  // this one plays, so the two take turns with two names.
  let latest: { readonly key: string; readonly place: 0 | 1 } | undefined;

  return Effect.fnUntraced(function* (item: SpokenMedia, capabilities: AudioCapabilities) {
    const key = `${item.kind}/${item.id}`;
    const place = latest?.key === key ? latest.place : latest?.place === 0 ? 1 : 0;
    latest = { key, place };
    const { address, deviceId } = yield* device;
    const path =
      item.kind === "book"
        ? `/api/items/${encodeURIComponent(item.id)}/play`
        : `/api/items/${encodeURIComponent(item.showId)}/play/${encodeURIComponent(item.id)}`;
    const open = (how: object) =>
      ask("api.items.play", path, {
        deviceInfo: { deviceId: `${deviceId}-${place}`, clientName: "Soundfold" },
        mediaPlayer: "Soundfold",
        ...how,
      }).pipe(Effect.flatMap(decode(Session)));

    const supportedMimeTypes = [...new Set(capabilities.map(({ contentType }) => contentType))];
    const canPlay = ({ mimeType, codec }: (typeof Session.Type)["audioTracks"][number]) =>
      capabilities.some(
        (able) =>
          able.contentType === mimeType &&
          // The server has many names for WAV's one codec, such as "pcm_s16le".
          (!able.codec || !codec || codec === able.codec || codec.startsWith(`${able.codec}_`)),
      );
    let session = yield* open({ supportedMimeTypes });
    // The server looks only at the type, which AAC and ALAC share.
    if (session.playMethod !== CONVERTED && !session.audioTracks.every(canPlay))
      session = yield* open({ supportedMimeTypes, forceTranscode: true });

    const toFile = ({
      index,
      duration,
      mimeType,
      codec,
    }: (typeof session.audioTracks)[number]): PlaybackFile => ({
      url: Redacted.make(`${address}/public/session/${session.id}/track/${index ?? 1}`),
      durationSeconds: duration,
      ...(mimeType ? { contentType: mimeType } : {}),
      ...(codec ? { codec } : {}),
    });
    const [first, ...others] = session.audioTracks;
    const media: PlaybackMedia = {
      files:
        session.playMethod === CONVERTED
          ? [
              {
                url: Redacted.make(`${address}/hls/${session.id}/output.m3u8`),
                durationSeconds: session.duration,
                contentType: HLS,
              },
            ]
          : [toFile(first), ...others.map(toFile)],
    };
    return media;
  });
}
