import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { Show } from "@soundfold/core";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";

import { Checkbox } from "#components/ui/checkbox.tsx";

import { ShowSpeed } from "../player/speed-select.tsx";
import { useCore, useListening } from "../player/use-player.ts";
import { useCommand } from "../use-command.ts";
import { EpisodeList } from "./episode-list.tsx";
import { ItemPage } from "./item-page.tsx";
import { showSearch } from "./library-search.ts";
import { LoadingLine } from "./loading-line.tsx";
import { MissingPage } from "./missing-page.tsx";
import { useShowsLibrary } from "./use-shows-library.ts";

export function ShowPage() {
  const { t } = useLingui();
  const { showId } = useParams({ from: "/library/shows/$showId" });
  const show = useShowsLibrary((library) => library.show(showId));
  if (show) return <ShownShow show={show} />;
  return <MissingPage name={t`Show`} intro={t`This Show isn't in your library.`} library="shows" />;
}

/** Whether its next Episode plays by itself, once Up Next has nothing. */
function AutoPlay({ showId }: { readonly showId: string }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const isOff = useListening((state) => state.showsWithoutAutoPlay.has(showId)) ?? false;
  if (!core) return null;
  return (
    <label className="mt-2 flex min-h-11 w-fit items-center gap-3 text-body">
      <Checkbox
        checked={!isOff}
        onCheckedChange={(checked) => void run(core.commands.player.setAutoPlay(showId, checked))}
      />
      {t`Auto-play the next Episode`}
    </label>
  );
}

function ShownShow({ show: { id, title, author, coverId, episodes } }: { readonly show: Show }) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const { unfinished = false } = useSearch({ from: "/library/shows/$showId" });
  const listed = useShowsLibrary((library) => library.episodesOf(id, unfinished)) ?? [];
  return (
    <ItemPage
      name={title}
      coverId={coverId}
      library="shows"
      intro={author}
      about={
        <>
          <p className="mt-2 text-body text-muted-foreground">
            <Plural value={episodes.length} one="# Episode" other="# Episodes" />
          </p>
          <ShowSpeed showId={id} />
          <AutoPlay showId={id} />
        </>
      }
    >
      <LoadingLine library="shows" />
      <section>
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <h2 className="text-title">
            <Trans>Episodes</Trans>
          </h2>
          {episodes.length > 0 && (
            <label className="flex min-h-11 items-center gap-3 text-body">
              <Checkbox
                checked={unfinished}
                onCheckedChange={(checked) =>
                  void navigate({
                    to: "/library/shows/$showId",
                    params: { showId: id },
                    search: showSearch({ unfinished: checked }),
                    replace: true,
                    resetScroll: false,
                  })
                }
              />
              {t`Unfinished only`}
            </label>
          )}
        </div>
        {listed.length > 0 ? (
          <EpisodeList name={`show ${id} ${unfinished}`} episodes={listed} isOfOneShow />
        ) : (
          <p className="mt-6 text-muted-foreground">
            {episodes.length === 0 ? (
              <Trans>Your server has no Episodes of this Show yet.</Trans>
            ) : (
              <Trans>You finished every Episode.</Trans>
            )}
          </p>
        )}
      </section>
    </ItemPage>
  );
}
