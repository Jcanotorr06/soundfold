import { useLingui } from "@lingui/react/macro";
import type { EpisodeOfShow } from "@soundfold/core";
import { dateText, lengthText, spokenLength } from "@soundfold/text";

/** Words that a screen reader says in full. */
interface Words {
  readonly shown: string;
  readonly spoken: string;
}

/** How long an Episode is, how much of it is left, or that it is finished. */
export function useEpisodeLength() {
  const { t } = useLingui();
  return ({ durationSeconds, heard }: EpisodeOfShow): Words => {
    if (!heard)
      return { shown: lengthText(durationSeconds), spoken: spokenLength(durationSeconds) };
    if (heard.finished) return { shown: t`Finished`, spoken: t`Finished` };
    const [length, spoken] = [lengthText(heard.secondsLeft), spokenLength(heard.secondsLeft)];
    return { shown: t`${length} left`, spoken: t`${spoken} left` };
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
