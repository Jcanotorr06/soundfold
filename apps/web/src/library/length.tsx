import { clockText, spokenClock } from "@soundfold/text";

/** How long a Track or a Chapter is, which a screen reader says in words. */
export function Length({ seconds }: { readonly seconds: number }) {
  return (
    <>
      <span aria-hidden>{clockText(seconds)}</span>
      <span className="sr-only">{spokenClock(seconds)}</span>
    </>
  );
}
