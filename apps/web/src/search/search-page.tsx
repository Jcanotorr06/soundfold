import { useLingui } from "@lingui/react/macro";
import { connectedMediums, type Medium } from "@soundfold/core";
import { searchStatus } from "@soundfold/text";
import { useEffect, useEffectEvent } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs.tsx";

import { LoadingShare } from "../library/loading-line.tsx";
import { MediumTab } from "../library/medium-tab.tsx";
import { RowList } from "../library/row-list.tsx";
import { Page } from "../shell/page.tsx";
import { useHome } from "../shell/use-home.ts";
import { SourceLibraryStatus } from "../sources/source-library-status.tsx";
import { useSource } from "../sources/use-source.ts";
import { useCommand } from "../use-command.ts";
import { ResultRow } from "./result-row.tsx";
import { useSearch } from "./use-search.ts";

const everything = "all";

/** Finds anything in every library at once. The words stay, so that going back finds the same results. */
export function SearchPage() {
  const { t } = useLingui();
  const run = useCommand();
  const { find, state } = useSearch();
  const share = useHome((home) => home.loadingShare());
  const music = useSource("music", (status) => status?.source);
  const spoken = useSource("books-and-shows", (status) => status?.source);
  const mediums = connectedMediums(music.state, spoken.state);
  const words = state?.words ?? "";
  const medium = state?.medium;

  function search(asked: string, within: Medium | undefined) {
    if (find) void run(find(asked, within));
  }
  const prepare = useEffectEvent(() => search(words, medium));
  useEffect(() => {
    if (find) prepare();
  }, [find]);
  return (
    <Page name={t`Search`}>
      <search>
        <label className="mt-8 block text-body text-muted-foreground">
          {t`What do you want to hear?`}
          <input
            type="search"
            value={words}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            aria-keyshortcuts="Control+K"
            onChange={(event) => search(event.target.value, medium)}
            className="mt-2 min-h-13 w-full rounded-xl border border-input bg-background px-4 py-2 text-body text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          />
        </label>
      </search>
      <div className="mt-6">
        <LoadingShare share={share} />
      </div>
      <SourceLibraryStatus kind="music" />
      <SourceLibraryStatus kind="books-and-shows" />
      <Tabs
        className="mt-6"
        value={medium ?? everything}
        onValueChange={(chosen) =>
          search(
            words,
            mediums.find((connected) => connected === chosen),
          )
        }
      >
        {/* With one Medium there is nothing to narrow. */}
        {mediums.length > 1 && (
          <TabsList aria-label={t`Medium`}>
            <TabsTrigger value={everything}>{t`All`}</TabsTrigger>
            {mediums.map((connected) => (
              <MediumTab key={connected} medium={connected} isChosen={connected === medium} />
            ))}
          </TabsList>
        )}
        <TabsContent value={medium ?? everything} tabIndex={-1}>
          <output className="mt-6 block text-body text-muted-foreground">
            {state &&
              searchStatus(state).map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
          </output>
          {state && (
            <RowList name="search" asked={`${medium} ${words}`} items={state.results}>
              {(result) => <ResultRow result={result} />}
            </RowList>
          )}
        </TabsContent>
      </Tabs>
    </Page>
  );
}

/** Puts focus in the search box, with the last words selected, so that typing replaces them. */
export function focusSearchBox() {
  const box = document.querySelector("main")?.querySelector<HTMLInputElement>("[type=search]");
  box?.focus();
  box?.select();
}
