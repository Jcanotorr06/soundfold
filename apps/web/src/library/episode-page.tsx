import { Trans, useLingui } from "@lingui/react/macro";
import { type EpisodeOfShow, isEpisodeBegun } from "@soundfold/core";
import { Link, useParams } from "@tanstack/react-router";

import { buttonVariants } from "#components/ui/button.tsx";
import { MenuButton } from "#components/with-menu.tsx";

import { ResumeFromDevice } from "../player/resume-from-device.tsx";
import { useCore } from "../player/use-player.ts";
import { useCommand } from "../use-command.ts";
import { useNow } from "../use-now.ts";
import { AddToUpNextButton, AddToUpNextItems } from "./add-to-up-next.tsx";
import { EpisodeCompletionItem } from "./completion-items.tsx";
import { EpisodeDetails, EpisodeList } from "./episode-list.tsx";
import { EpisodeNotes } from "./episode-notes.tsx";
import { ItemPage } from "./item-page.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { MissingPage } from "./missing-page.tsx";
import { PlayOrResume } from "./play-buttons.tsx";
import { useShowsLibrary } from "./use-shows-library.ts";

export function EpisodePage() {
  const { t } = useLingui();
  const { episodeId } = useParams({ from: "/library/episodes/$episodeId" });
  const episode = useShowsLibrary((library) => library.episode(episodeId));
  // By its ID, so that another Episode doesn't start with the notes of this one.
  if (episode) return <ShownEpisode key={episodeId} episode={episode} />;
  return (
    <MissingPage name={t`Episode`} intro={t`This Episode isn't in your library.`} library="shows" />
  );
}

function ShownEpisode({ episode }: { readonly episode: EpisodeOfShow }) {
  const run = useCommand();
  const core = useCore();
  const now = useNow();
  const others = useShowsLibrary((library) => library.othersThan(episode)) ?? [];
  const { id, title, show } = episode;
  return (
    <ItemPage
      name={title}
      coverId={show.coverId}
      library="shows"
      about={
        <>
          <p className="mt-2 text-body text-muted-foreground">
            <EpisodeDetails episode={episode} now={now} />
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <PlayOrResume
              begun={isEpisodeBegun(episode)}
              onPlay={() => {
                if (core) void run(core.commands.player.playEpisode(id));
              }}
            />
            <Link
              to="/library/shows/$showId"
              params={{ showId: show.id }}
              className={buttonVariants({ variant: "secondary" })}
            >
              {show.title}
            </Link>
            <AddToUpNextButton episode={episode} onPage />
            <MenuButton
              name={title}
              items={
                <>
                  <AddToUpNextItems episode={episode} />
                  <EpisodeCompletionItem episode={episode} />
                </>
              }
            />
          </div>
          <ResumeFromDevice item={{ kind: "episode", id }} />
        </>
      }
    >
      <LoadingLine library="shows" />
      <EpisodeNotes id={id} showId={show.id} />
      {others.length > 0 && (
        <section className="mt-section">
          <h2 className="text-title">
            <Trans>More Episodes</Trans>
          </h2>
          <EpisodeList name={`others ${id}`} episodes={others} isOfOneShow />
        </section>
      )}
    </ItemPage>
  );
}
