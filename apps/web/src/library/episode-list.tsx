import { Trans, useLingui } from "@lingui/react/macro";
import { type EpisodeOfShow, isEpisodeBegun } from "@soundfold/core";
import { dateText, lengthText, spokenLength } from "@soundfold/text";
import { Link } from "@tanstack/react-router";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";
import { WithMenu } from "#components/with-menu.tsx";

import { useCore } from "../player/use-player.ts";
import { useCommand } from "../use-command.ts";
import { useNow } from "../use-now.ts";
import { AddToUpNextButton, AddToUpNextItems } from "./add-to-up-next.tsx";
import { EpisodeCompletionItem } from "./completion-items.tsx";
import { GoToShowItem } from "./go-to-show-item.tsx";
import { HeardLine, TimeLeft } from "./how-far.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { rowClassName, RowList } from "./row-list.tsx";

/** Episodes below each other, on a page of their own or on that of their Show. */
export function EpisodeList({
  name,
  episodes,
  isOfOneShow = false,
}: {
  /** Tells the list from others, so that going back finds the same place in it. */
  readonly name: string;
  readonly episodes: ReadonlyArray<EpisodeOfShow>;
  /** Where the page already says which Show they are of. */
  readonly isOfOneShow?: boolean;
}) {
  const now = useNow();
  return (
    <RowList name={name} items={episodes}>
      {(episode) => (
        <WithMenu
          name={episode.title}
          className="flex items-center"
          items={
            <>
              <AddToUpNextItems episode={episode} />
              <EpisodeCompletionItem episode={episode} />
              {!isOfOneShow && <GoToShowItem showId={episode.showId} />}
            </>
          }
        >
          <EpisodeLink episode={episode} now={now} withShow={!isOfOneShow} />
          <PlayEpisode episode={episode} />
          <AddToUpNextButton episode={episode} />
        </WithMenu>
      )}
    </RowList>
  );
}

export function EpisodeLink({
  episode,
  now,
  withShow,
}: {
  readonly episode: EpisodeOfShow;
  readonly now: number;
  readonly withShow: boolean;
}) {
  const { id, title, show } = episode;
  return (
    <Link to="/library/episodes/$episodeId" params={{ episodeId: id }} className={rowClassName}>
      {withShow && (
        <span className="w-12 shrink-0">
          <LibraryCover coverId={show.coverId} library="shows" />
        </span>
      )}
      <span className="min-w-0 grow">
        <span className="block text-body">{title}</span>
        {withShow && <span className="block text-caption text-muted-foreground">{show.title}</span>}
        <span className="block text-caption text-muted-foreground">
          <EpisodeDetails episode={episode} now={now} />
        </span>
      </span>
    </Link>
  );
}

export function PlayEpisode({ episode }: { readonly episode: EpisodeOfShow }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const { id, title } = episode;
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={isEpisodeBegun(episode) ? t`Resume ${title}` : t`Play ${title}`}
      onClick={() => {
        if (core) void run(core.commands.player.playEpisode(id));
      }}
    >
      <Icon name="playFill" />
    </Button>
  );
}

/** When it was published, and how long it is or how much of it is left. */
export function EpisodeDetails({
  episode: { publishedAt, durationSeconds, heard },
  now,
}: {
  readonly episode: EpisodeOfShow;
  readonly now: number;
}) {
  return (
    <>
      {publishedAt !== undefined && `${dateText(publishedAt, now)} · `}
      {!heard ? (
        <>
          <span aria-hidden>{lengthText(durationSeconds)}</span>
          <span className="sr-only">{spokenLength(durationSeconds)}</span>
        </>
      ) : heard.finished ? (
        <Trans>Finished</Trans>
      ) : (
        <>
          <TimeLeft seconds={heard.secondsLeft} />
          <HeardLine share={heard.share} className="mt-2 max-w-48" />
        </>
      )}
    </>
  );
}
