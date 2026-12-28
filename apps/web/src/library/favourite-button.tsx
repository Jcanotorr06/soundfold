import { useLingui } from "@lingui/react/macro";
import type { Favourite } from "@soundfold/core";
import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";
import { useCommand } from "../use-command.ts";
import { useMusicLibrary } from "./use-music-library.ts";

export function FavouriteButton({
  kind,
  id,
  title,
  tabIndex,
}: Favourite & { readonly title: string; readonly tabIndex?: number }) {
  const { t } = useLingui();
  const run = useCommand();
  const favourites = useMusicLibrary((library) => library.favourites);
  const pressed = useMusicLibrary((library) => library.favourites?.isFavourite({ kind, id }));
  if (!favourites || pressed === undefined) return null;
  return (
    <Button
      variant="ghost"
      size="icon"
      className="shrink-0"
      {...(tabIndex === undefined ? {} : { tabIndex })}
      aria-label={t`Favourite: ${title}`}
      aria-pressed={pressed}
      onClick={() => void run(favourites.set({ kind, id }))}
    >
      <Icon name={pressed ? "heartFill" : "heart"} />
    </Button>
  );
}
