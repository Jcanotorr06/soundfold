import { Trans } from "@lingui/react/macro";
import { lengthText, spokenLength } from "@soundfold/text";

/** How far an unfinished Book or Episode is, as a line and in words. */
export function HowFar({
  share,
  secondsLeft,
}: {
  /** From 0 to 1. */
  readonly share: number;
  readonly secondsLeft: number;
}) {
  return (
    <>
      <HeardLine share={share} className="mt-2" />
      <span className="mt-1 block text-caption text-muted-foreground">
        <TimeLeft seconds={secondsLeft} />
      </span>
    </>
  );
}

/** The words beside it say the same, so a screen reader leaves it out. */
export function HeardLine({
  share,
  className,
}: {
  readonly share: number;
  readonly className: string;
}) {
  return (
    <span
      aria-hidden
      data-slot="progress"
      className={`${className} block h-1 overflow-hidden rounded-full bg-secondary`}
      style={{ "--heard": `${share * 100}%` }}
    >
      <span className="block h-full w-(--heard) bg-primary" />
    </span>
  );
}

export function TimeLeft({ seconds }: { readonly seconds: number }) {
  const [length, spoken] = [lengthText(seconds), spokenLength(seconds)];
  return (
    <>
      <span aria-hidden>
        <Trans>{length} left</Trans>
      </span>
      <span className="sr-only">
        <Trans>{spoken} left</Trans>
      </span>
    </>
  );
}
