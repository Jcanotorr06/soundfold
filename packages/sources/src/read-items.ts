import { logProblem } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const decodeId = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.NonEmptyString }));
export const idOf = (raw: unknown) => Option.getOrUndefined(decodeId(raw))?.id;

/** Notes an item that couldn't be read, by its ID if it has any. */
export const logMalformed = (kind: string, id: string | undefined) =>
  logProblem("reply.malformed", { item: { kind, id: id ?? "none" } });

/**
 * Reads each item on its own, so that a malformed one can't break the rest. That one is reported by its
 * ID, if it has any.
 */
export function reader<Raw, Item>(
  /** For the log. */
  kind: string,
  schema: Schema.Codec<Raw, unknown>,
  convert: (raw: Raw) => Item,
  identify = idOf,
) {
  const decode = Schema.decodeUnknownOption(schema);
  return Effect.fnUntraced(function* (raws: ReadonlyArray<unknown>) {
    const items: Array<Item> = [];
    const unreadable: Array<string | undefined> = [];
    for (const raw of raws) {
      const decoded = decode(raw);
      if (Option.isSome(decoded)) {
        items.push(convert(decoded.value));
        continue;
      }
      const id = identify(raw);
      unreadable.push(id);
      yield* logMalformed(kind, id);
    }
    return { items, unreadable };
  });
}
