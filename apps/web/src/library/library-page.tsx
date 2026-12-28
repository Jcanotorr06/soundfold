import { Trans, useLingui } from "@lingui/react/macro";
import { type AlbumOrder, connectedMediums, mediumToBrowse } from "@soundfold/core";
import { libraryHeading } from "@soundfold/text";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";

import { buttonVariants } from "#components/ui/button.tsx";
import { NativeSelect, NativeSelectOption } from "#components/ui/native-select.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs.tsx";

import { RecentQueuesRow } from "../player/recent-queues.tsx";
import { useSetting } from "../settings/use-setting.ts";
import { Page } from "../shell/page.tsx";
import { useSource } from "../sources/use-source.ts";
import { settings } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { AlbumGrid } from "./album-grid.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

const orders: ReadonlyArray<AlbumOrder> = ["name", "year", "recently-added", "recently-played"];

/** What the address says for an order. By name, it says nothing. */
export function librarySearch(sort: unknown): { sort?: Exclude<AlbumOrder, "name"> } {
  const order = orders.find((known) => known === sort);
  return order === undefined || order === "name" ? {} : { sort: order };
}

export function LibraryPage() {
  const { t } = useLingui();
  const run = useCommand();
  const music = useSource("music", (status) => status?.source);
  const spoken = useSource("books-and-shows", (status) => status?.source);
  const last = useSetting((state) => state.libraryMedium);
  const mediums = connectedMediums(music.state, spoken.state);
  const medium = mediumToBrowse(mediums, last);
  return (
    <Page name={t`Library`} wide>
      <Tabs
        className="mt-8"
        value={medium}
        onValueChange={(chosen) => {
          const libraryMedium = mediums.find((connected) => connected === chosen);
          if (libraryMedium) void run(settings.change({ libraryMedium }));
        }}
      >
        {/* With one Medium there is nothing to choose. */}
        {mediums.length > 1 && (
          <TabsList aria-label={t`Medium`} className="mb-8">
            {mediums.map((connected) => (
              <TabsTrigger key={connected} value={connected}>
                {libraryHeading(connected)}
              </TabsTrigger>
            ))}
          </TabsList>
        )}
        {mediums.map((connected) => (
          <TabsContent key={connected} value={connected} tabIndex={-1}>
            {connected === "music" ? (
              <Albums />
            ) : (
              <p className="text-title text-muted-foreground">
                <Trans>What is on your servers will appear here.</Trans>
              </p>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </Page>
  );
}

function Albums() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const { sort } = useSearch({ from: "/library" });
  const order = sort ?? "name";
  const albums = useMusicLibrary((library) => library.albums(order)) ?? [];
  const status = useMusicLibrary(({ state }) => state.getState().status);
  return (
    <>
      <LoadingLine />
      <RecentQueuesRow />
      <Link
        to="/library/favourites"
        className={buttonVariants({ variant: "outline", className: "mt-4" })}
      >
        <Trans>Favourites</Trans>
      </Link>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-heading">
          <Trans>Albums</Trans>
        </h2>
        <NativeSelect
          aria-label={t`Sort by`}
          value={order}
          onChange={({ target }) =>
            void navigate({
              to: "/library",
              search: librarySearch(target.value),
              replace: true,
              resetScroll: false,
            })
          }
        >
          <NativeSelectOption value="name">{t`Name`}</NativeSelectOption>
          <NativeSelectOption value="year">{t`Year`}</NativeSelectOption>
          <NativeSelectOption value="recently-added">{t`Recently added`}</NativeSelectOption>
          <NativeSelectOption value="recently-played">{t`Recently played`}</NativeSelectOption>
        </NativeSelect>
      </div>
      {albums.length > 0 ? (
        <AlbumGrid albums={albums} />
      ) : (
        status === "whole" && (
          <p className="mt-6 text-title text-muted-foreground">
            <Trans>There is no music on your server yet.</Trans>
          </p>
        )
      )}
    </>
  );
}
