import { useLingui } from "@lingui/react/macro";
import { connectedMediums, type Medium, type SearchResult } from "@soundfold/core";
import { libraryHeading, searchStatus } from "@soundfold/text";
import { useEffect, useEffectEvent, useRef } from "react";
import { Pressable, TextInput, type TextInputInstance, View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { Text } from "../components/text.tsx";
import { ChoiceRow } from "../library/choice-row.tsx";
import { LoadingShare } from "../library/loading-line.tsx";
import { RowList } from "../library/row-list.tsx";
import { ScreenHeading } from "../shell/screen.tsx";
import { useHome } from "../shell/use-home.ts";
import { SourceLibraryStatus } from "../sources/source-library-status.tsx";
import { useSource } from "../sources/use-source.ts";
import { useCommand } from "../use-command.ts";
import { ResultRow } from "./result-row.tsx";
import { useSearch } from "./use-search.ts";

const everything = "all";
const nothing: ReadonlyArray<SearchResult> = [];
/** How much higher than a title and the line below it a cover makes a row, in dp. */
const COVER = 5;

/** Finds anything in every library at once. */
export function SearchScreen() {
  const { t } = useLingui();
  const run = useCommand();
  const { find, state } = useSearch();
  const share = useHome((home) => home.loadingShare());
  const music = useSource("music", (status) => status?.source);
  const spoken = useSource("books-and-shows", (status) => status?.source);
  const box = useRef<TextInputInstance>(null);
  const mediums = connectedMediums(music.state, spoken.state);
  const words = state?.words ?? "";
  const medium = state?.medium;
  const label = t`What do you want to hear?`;

  function search(asked: string, within: Medium | undefined) {
    if (find) void run(find(asked, within));
  }
  const prepare = useEffectEvent(() => search(words, medium));
  useEffect(() => {
    if (find) prepare();
  }, [find]);
  return (
    <RowList
      items={state?.results ?? nothing}
      extraOf={() => COVER}
      header={
        <View className="px-gutter pt-safe-offset-16 pb-4">
          <ScreenHeading heading={t`Search`} />
          <Text className="mt-8 text-body text-muted-foreground">{label}</Text>
          <View className="mt-2 justify-center">
            <TextInput
              ref={box}
              testID="search-box"
              accessibilityLabel={label}
              // The box keeps what is typed by itself, so that no letter waits for the app.
              defaultValue={words}
              onChangeText={(asked) => search(asked, medium)}
              autoCapitalize="none"
              autoCorrect={false}
              inputMode="search"
              returnKeyType="search"
              className="min-h-14 rounded-xl border border-input bg-background py-2 ps-4 pe-14 font-sans text-body text-foreground"
            />
            {words !== "" && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t`Clear`}
                className="absolute end-1 size-12 items-center justify-center rounded-full active:bg-secondary"
                onPress={() => {
                  box.current?.clear();
                  search("", medium);
                  box.current?.focus();
                }}
              >
                <Icon name="x" />
              </Pressable>
            )}
          </View>
          <View className="mt-4">
            <LoadingShare share={share} />
          </View>
          <SourceLibraryStatus kind="music" />
          <SourceLibraryStatus kind="books-and-shows" />
          {/* With one Medium there is nothing to narrow. */}
          {mediums.length > 1 && (
            <View className="mt-4">
              <ChoiceRow
                name={t`Medium`}
                kind="tab"
                value={medium ?? everything}
                options={[
                  { value: everything, label: t`All` },
                  ...mediums.map((value) => ({ value, label: libraryHeading(value) })),
                ]}
                onChange={(chosen) => search(words, chosen === everything ? undefined : chosen)}
              />
            </View>
          )}
          <View accessibilityLiveRegion="polite" className="mt-4">
            {state &&
              searchStatus(state).map((line) => (
                <Text key={line} className="text-body text-muted-foreground">
                  {line}
                </Text>
              ))}
          </View>
        </View>
      }
    >
      {(result) => <ResultRow result={result} />}
    </RowList>
  );
}
