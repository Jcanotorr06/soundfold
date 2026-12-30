import type { EpisodeOfShow } from "@soundfold/core";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { WithMenu } from "#components/with-menu.tsx";

import { AddToUpNextItems } from "./add-to-up-next.tsx";
import { EpisodeCompletionItem } from "./completion-items.tsx";
import { tileClassName } from "./cover-grid.tsx";
import { GoToShowItem } from "./go-to-show-item.tsx";
import { LibraryCover } from "./library-cover.tsx";

export const EpisodeMenuItems = ({ episode }: { readonly episode: EpisodeOfShow }) => (
  <>
    <AddToUpNextItems episode={episode} />
    <EpisodeCompletionItem episode={episode} />
    <GoToShowItem showId={episode.show.id} />
  </>
);

/** An Episode in a row of covers. It opens its page. */
export function EpisodeTile({
  episode,
  button,
  children,
}: {
  readonly episode: EpisodeOfShow;
  /** In the corner of its cover. */
  readonly button?: ReactNode;
  /** More about it, below its Show. */
  readonly children?: ReactNode;
}) {
  const { id, title, show } = episode;
  return (
    <WithMenu
      name={title}
      className="relative"
      // Beside the text. The margin is as large as the item is wide, and so is the cover.
      buttonClassName="absolute -end-3 top-1 mt-[100%]"
      items={<EpisodeMenuItems episode={episode} />}
    >
      <Link to="/library/episodes/$episodeId" params={{ episodeId: id }} className={tileClassName}>
        <LibraryCover coverId={show.coverId} library="shows" />
        <span className="mt-3 block pe-8 text-body">{title}</span>
        <span className="block pe-8 text-caption text-muted-foreground">{show.title}</span>
        {children}
      </Link>
      {button && <div className="absolute end-2 top-2 rounded-full bg-background">{button}</div>}
    </WithMenu>
  );
}
