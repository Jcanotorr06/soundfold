import { useLingui } from "@lingui/react/macro";
import { type SourceKind, withLibraryHidden } from "@soundfold/core";
import { useId } from "react";

import { Checkbox } from "#components/ui/checkbox.tsx";

import { type LibraryKind, useLibrary } from "../library/use-library.ts";
import { settings } from "../start-up.ts";
import { useCommand } from "../use-command.ts";

/** Which of a server's libraries this device shows. */
export function ServerLibraries({ kind }: { readonly kind: SourceKind }) {
  const { t } = useLingui();
  if (kind === "music") return <Libraries kind="music" name={t`Music libraries`} />;
  return (
    <>
      <Libraries kind="books" name={t`Book libraries`} />
      <Libraries kind="shows" name={t`Show libraries`} />
    </>
  );
}

function Libraries({ kind, name }: { readonly kind: LibraryKind; readonly name: string }) {
  const { t } = useLingui();
  const run = useCommand();
  const intro = useId();
  const libraries = useLibrary(kind, (library) => library.serverLibraries()) ?? [];
  // With one there is nothing to choose.
  if (libraries.length < 2) return null;
  const shown = libraries.filter(({ isHidden }) => !isHidden);
  return (
    <fieldset className="mt-section" aria-describedby={intro}>
      <legend className="text-caption text-muted-foreground">{name}</legend>
      <p id={intro} className="mt-2 mb-1 text-body">
        {t`Your library, Search and Home show the checked ones on this device. At least one stays checked.`}
      </p>
      {libraries.map((library) => (
        <label key={library.id} className="flex min-h-11 items-center gap-3 text-body">
          <Checkbox
            checked={!library.isHidden}
            disabled={!library.isHidden && shown.length === 1}
            onCheckedChange={(isShown) => {
              const { hiddenLibraries } = settings.state.getState();
              void run(settings.change(withLibraryHidden(hiddenLibraries, library, !isShown)));
            }}
          />
          {library.title}
        </label>
      ))}
    </fieldset>
  );
}
