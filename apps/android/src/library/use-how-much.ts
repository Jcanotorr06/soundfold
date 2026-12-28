import { useLingui } from "@lingui/react/macro";
import type { EpisodeOfShow } from "@soundfold/core";
import { dateText, lengthText, spokenLength } from "@soundfold/text";
import { useState } from "react";

/** How long an Episode is, or how much of it is left: as it is shown, and as it is spoken. */
export function useHowMuch() {
  const { t } = useLingui();
  return ({
    durationSeconds,
    heard,
  }: Pick<EpisodeOfShow, "durationSeconds" | "heard">): readonly [string, string] => {
    if (!heard) return [lengthText(durationSeconds), spokenLength(durationSeconds)];
    if (heard.finished) return [t`Finished`, t`Finished`];
    const [length, spoken] = [lengthText(heard.secondsLeft), spokenLength(heard.secondsLeft)];
    return [t`${length} left`, t`${spoken} left`];
  };
}

/** The same, after the date when the Episode was published. */
export function useDateAndLength() {
  const [now] = useState(() => Date.now());
  const howMuch = useHowMuch();
  return (episode: EpisodeOfShow): readonly [string, string] => {
    const { publishedAt } = episode;
    const [shown, spoken] = howMuch(episode);
    if (publishedAt === undefined) return [shown, spoken];
    const date = dateText(publishedAt, now);
    return [`${date} · ${shown}`, `${date}, ${spoken}`];
  };
}
