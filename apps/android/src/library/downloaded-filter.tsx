import { useLingui } from "@lingui/react/macro";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Text } from "../components/text.tsx";
import { DownloadsRow } from "../downloads/downloads-screen.tsx";
import { useDownloadedIds, useDownloads } from "../downloads/use-downloads.ts";
import { pillLooks } from "./choice-row.tsx";
import { type DownloadedParam, type LibraryKind, useDownloadedOnly } from "./use-library.ts";

/** Leaves only what is Downloaded on this screen, and on the pages that open from it. */
function DownloadedFilter({ onPage = false }: { readonly onPage?: boolean }) {
  const { t } = useLingui();
  const router = useRouter();
  const isOn = useDownloadedOnly();
  const { className, chosen, other } = pillLooks;
  const colors = isOn ? chosen : other;
  return (
    <Pressable
      accessibilityRole="togglebutton"
      accessibilityLabel={t`Downloaded only`}
      accessibilityState={{ checked: isOn }}
      className="min-h-12 justify-center active:opacity-80"
      onPress={() => router.setParams({ downloaded: isOn ? "0" : "1" } satisfies DownloadedParam)}
    >
      <View className={`justify-center ${className} ${colors.className}`}>
        <Text className={`shrink text-body ${colors.textClassName}`}>
          {/* A page also says "Downloaded" of a Download that has finished. */}
          {onPage ? t`Downloaded only` : t`Downloaded`}
        </Text>
      </View>
    </Pressable>
  );
}

/** The filter of a library, beside its order. While it is on, the Downloads page is one tap away. */
export function FilterRow({ children }: { readonly children?: ReactNode }) {
  const hasFilter = useDownloads() !== undefined;
  const isOn = useDownloadedOnly();
  if (!hasFilter && !children) return null;
  return (
    <View className="px-gutter pb-4">
      <View className="flex-row flex-wrap items-center gap-x-4 gap-y-2">
        {hasFilter && <DownloadedFilter />}
        {children && <View className="ms-auto">{children}</View>}
      </View>
      {isOn && <DownloadsRow />}
    </View>
  );
}

/** On a page that was opened from a screen with the filter on, so that it can be taken off there too. */
export function PageFilter() {
  const { downloaded } = useLocalSearchParams<DownloadedParam>();
  const hasFilter = useDownloads() !== undefined;
  if (!hasFilter || downloaded === undefined) return null;
  return (
    <View className="mt-6 items-start">
      <DownloadedFilter onPage />
    </View>
  );
}

const heardIn = { music: "track", books: "book", shows: "episode" } as const;

/** Whether the filter leaves nothing of a whole library, which is also certain while that still loads. */
export function useHasNoneDownloaded(library: LibraryKind) {
  const { size } = useDownloadedIds(heardIn[library]);
  return useDownloadedOnly() && size === 0;
}

/** What a list says while the filter leaves nothing of it. */
export function useNothingDownloaded() {
  const { t } = useLingui();
  return useDownloadedOnly() ? t`Nothing here is Downloaded.` : undefined;
}

/** The same on a page. */
export function NothingDownloaded({ of }: { readonly of: ReadonlyArray<unknown> }) {
  const words = useNothingDownloaded();
  if (of.length > 0 || words === undefined) return null;
  return <Text className="text-title text-muted-foreground">{words}</Text>;
}
