import {
  SourceFailure,
  type AudioCapabilities,
  type PlaybackMedia,
  type SourceEffect,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import type * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { toBytes } from "./file-size.ts";

const AudioStream = Schema.Struct({ container: Schema.String, codec: Schema.String });

/** The parts of a reply that say what a Track is and how it can be played. */
export const streamReply = {
  song: Schema.optional(
    Schema.Struct({
      contentType: Schema.optional(Schema.String),
      duration: Schema.optional(Schema.Finite),
      /** In bytes. */
      size: Schema.optionalKey(Schema.Unknown),
      played: Schema.optionalKey(Schema.Unknown),
    }),
  ),
  transcodeDecision: Schema.optional(
    Schema.Struct({
      canDirectPlay: Schema.Boolean,
      sourceStream: AudioStream,
      transcodeStream: Schema.optional(AudioStream),
    }),
  ),
};
const Reply = Schema.Struct(streamReply);

export type StreamEndpoint = "getSong" | "getTranscodeDecision";

/** What Navidrome calls the files of each type. */
const CONTAINERS: Readonly<Record<string, ReadonlyArray<string>>> = {
  "audio/flac": ["flac"],
  "audio/mpeg": ["mp3"],
  "audio/mp4": ["mp4", "m4a"],
  "audio/ogg": ["ogg", "opus"],
  "audio/wav": ["wav"],
};
const CONVERTED: Readonly<Record<string, string>> = { flac: "audio/flac", mp3: "audio/mpeg" };

const protocols = ["http"];

/** Every client can play MP3. FLAC comes first, because it loses nothing. */
const conversions = (capabilities: AudioCapabilities) =>
  capabilities.some(({ contentType }) => contentType === "audio/flac") ? ["flac", "mp3"] : ["mp3"];

const describe = (capabilities: AudioCapabilities) =>
  JSON.stringify({
    name: "Soundfold",
    platform: "Soundfold",
    directPlayProfiles: capabilities.map(({ contentType, codec }) => ({
      containers: CONTAINERS[contentType] ?? [],
      audioCodecs: codec === undefined ? [] : [codec],
      protocols,
    })),
    transcodingProfiles: conversions(capabilities).map((format) => ({
      container: format,
      audioCodec: format,
      protocol: "http",
    })),
  });

/**
 * Asks for the original, or for a conversion of what the device can't play. The server says which codec
 * is in a file, because AAC and ALAC files have the same type.
 */
export const resolveTrack = (
  ask: (
    endpoint: StreamEndpoint,
    params: Readonly<Record<string, string>>,
    body?: string,
  ) => SourceEffect<typeof Reply.Type>,
  addressOf: (params: Readonly<Record<string, string>>) => SourceEffect<Redacted.Redacted>,
) =>
  Effect.fnUntraced(function* (trackId: string, capabilities: AudioCapabilities) {
    const [{ song }, { transcodeDecision }] = yield* Effect.all(
      [
        ask("getSong", { id: trackId }),
        ask(
          "getTranscodeDecision",
          { mediaId: trackId, mediaType: "song" },
          describe(capabilities),
        ),
      ],
      { concurrency: "unbounded" },
    );
    if (!song || !transcodeDecision) return yield* new SourceFailure({ reason: "invalid-reply" });
    const { canDirectPlay, sourceStream, transcodeStream } = transcodeDecision;
    const stream = canDirectPlay ? sourceStream : transcodeStream;
    if (!stream) return yield* new SourceFailure({ reason: "refused" });
    // Without "raw", the server's settings for this player could still convert it.
    const url = yield* addressOf({
      id: trackId,
      format: canDirectPlay ? "raw" : stream.container,
    });
    const contentType = canDirectPlay ? song.contentType : CONVERTED[stream.container];
    const media: PlaybackMedia = {
      files: [
        {
          url,
          durationSeconds: song.duration ?? 0,
          codec: stream.codec,
          ...(contentType === undefined ? {} : { contentType }),
          // That of a conversion isn't known.
          ...(canDirectPlay && toBytes(song.size)),
        },
      ],
    };
    return media;
  });
