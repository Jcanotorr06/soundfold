import { useLingui } from "@lingui/react/macro";
import type { Favourite } from "@soundfold/core";
import { Pressable } from "react-native";
import { Icon } from "../components/icon.tsx";
import { useCommand } from "../use-command.ts";
import { useMusicLibrary } from "./use-music-library.ts";

export function FavouriteButton({ kind, id, title }: Favourite & { readonly title: string }) {
  const { t } = useLingui();
  const run = useCommand();
  const favourites = useMusicLibrary((library) => library.favourites);
  const pressed = useMusicLibrary((library) => {
    const shown = library.favourites?.state.getState();
    return kind === "track" ? shown?.trackIds.has(id) : shown?.albumIds.has(id);
  });
  if (!favourites || pressed === undefined) return null;
  return (
    <Pressable
      accessibilityRole="togglebutton"
      accessibilityState={{ checked: pressed }}
      accessibilityLabel={t`Favourite: ${title}`}
      className="size-12 shrink-0 items-center justify-center rounded-full active:bg-secondary"
      onPress={() => void run(favourites.set({ kind, id }))}
    >
      <Icon name={pressed ? "heartFill" : "heart"} />
    </Pressable>
  );
}
