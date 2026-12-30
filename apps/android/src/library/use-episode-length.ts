import { useLingui } from "@lingui/react/macro";
import type { EpisodeOfShow } from "@soundfold/core";
import { dateText, lengthText, spokenLength } from "@soundfold/text";

/** Words that a screen reader says in full. */
interface Words {
  readonly shown: string;
  readonly spoken: string;
}

/** How much is left of something that was begun. */
export function useTimeLeft() {
  const { t } = useLingui();
  return (seconds: number): Words => {
    const [length, spoken] = [lengthText(seconds), spokenLength(seconds)];
    return { shown: t`${length} left`, spoken: t`${spoken} left` };
  };
}

/** How long an Episode is, how much of it is left, or that it is finished. */
export function useEpisodeLength() {
  const { t } = useLingui();
  const timeLeft = useTimeLeft();
  return ({ durationSeconds, heard }: EpisodeOfShow): Words => {
    if (!heard)
      return { shown: lengthText(durationSeconds), spoken: spokenLength(durationSeconds) };
    if (heard.finished) return { shown: t`Finished`, spoken: t`Finished` };
    return timeLeft(heard.secondsLeft);
  };
}

/** The same, after the date when the Episode was published. */
export function useEpisodeDetails(now: number) {
  const lengthOf = useEpisodeLength();
  return (episode: EpisodeOfShow): Words => {
    const { publishedAt } = episode;
    const { shown, spoken } = lengthOf(episode);
    if (publishedAt === undefined) return { shown, spoken };
    const date = dateText(publishedAt, now);
    return { shown: `${date} · ${shown}`, spoken: `${date}, ${spoken}` };
  };
}
