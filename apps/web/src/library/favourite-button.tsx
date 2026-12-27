import { useLingui } from "@lingui/react/macro";
import type { Favourite } from "@soundfold/core";
import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";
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
    <Button
      variant="ghost"
      size="icon"
      className="shrink-0"
      aria-label={t`Favourite: ${title}`}
      aria-pressed={pressed}
      onClick={() => void run(favourites.set({ kind, id }))}
    >
      <Icon name={pressed ? "heartFill" : "heart"} />
    </Button>
  );
}
