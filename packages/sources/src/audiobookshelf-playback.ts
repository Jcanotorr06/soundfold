import {
  type AudioCapabilities,
  canPlay,
  HLS,
  type PlaybackFile,
  type PlaybackMedia,
  type SourceEffect,
  SourceFailure,
  type SpokenMedia,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { type Ask, AudioFormat, decode, list, toFormat } from "./audiobookshelf-lists.ts";
import { toBytes } from "./file-size.ts";

const CONVERTED = 2;

const File = Schema.Struct({
  /** What the server finds the file by. */
  ino: Schema.NonEmptyString,
  duration: Schema.Finite,
  metadata: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ size: Schema.optionalKey(Schema.Unknown) })),
  ),
  ...AudioFormat.fields,
});
const BookFiles = Schema.Struct({
  media: Schema.Struct({ tracks: Schema.NonEmptyArray(File) }),
});
const ShowFiles = Schema.Struct({
  media: Schema.Struct({ episodes: list }),
});
const EpisodeFile = Schema.Struct({ audioFile: File });
const hasId = Schema.is(Schema.Struct({ id: Schema.String }));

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
    let session = yield* open({ supportedMimeTypes });
    // The server looks only at the type, which AAC and ALAC share.
    const isPlayable = session.audioTracks.every(({ mimeType, codec }) =>
      canPlay(capabilities, { contentType: mimeType, codec }),
    );
    if (session.playMethod !== CONVERTED && !isPlayable)
      session = yield* open({ supportedMimeTypes, forceTranscode: true });

    const toFile = ({
      index,
      duration,
      ...file
    }: (typeof session.audioTracks)[number]): PlaybackFile => ({
      url: Redacted.make(`${address}/public/session/${session.id}/track/${index ?? 1}`),
      durationSeconds: duration,
      ...toFormat(file),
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

/**
 * Finds the files of a Book or an Episode through the item itself, which needs the sign-in. It opens no
 * session: that could end the one that plays, and counts as listening.
 */
export const resolveOriginals = (
  ask: Ask,
  /** What the server needs to give a file, as of now. */
  device: SourceEffect<{
    readonly address: string;
    readonly headers: Readonly<Record<string, string>>;
  }>,
) =>
  Effect.fnUntraced(function* (item: SpokenMedia) {
    const path = `/api/items/${encodeURIComponent(item.kind === "book" ? item.id : item.showId)}`;
    const reply = yield* ask("api.items.read", `${path}?expanded=1`);
    // This comes after the request, which renews a session that has ended.
    const { address, headers } = yield* device;
    const toFile = ({ ino, duration, metadata, ...file }: typeof File.Type): PlaybackFile => ({
      url: Redacted.make(`${address}${path}/file/${encodeURIComponent(ino)}/download`),
      headers: Redacted.make(headers),
      durationSeconds: duration,
      ...toFormat(file),
      ...toBytes(metadata?.size),
    });
    if (item.kind === "book") {
      const { media } = yield* decode(BookFiles)(reply);
      const [first, ...others] = media.tracks;
      return { files: [toFile(first), ...others.map(toFile)] } satisfies PlaybackMedia;
    }
    const { media } = yield* decode(ShowFiles)(reply);
    const episode = media.episodes.filter(hasId).find(({ id }) => id === item.id);
    if (!episode) return yield* new SourceFailure({ reason: "missing" });
    const { audioFile } = yield* decode(EpisodeFile)(episode);
    return { files: [toFile(audioFile)] } satisfies PlaybackMedia;
  });
