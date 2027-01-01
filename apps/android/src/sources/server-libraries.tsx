import { useLingui } from "@lingui/react/macro";
import { type SourceKind, withLibraryHidden } from "@soundfold/core";
import { View } from "react-native";

import { CheckBox } from "../components/check-box.tsx";
import { Text } from "../components/text.tsx";
import { GroupHeading } from "../settings/settings-parts.tsx";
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
  const libraries = useLibrary(kind, (library) => library.serverLibraries()) ?? [];
  // With one there is nothing to choose.
  if (libraries.length < 2) return null;
  const shown = libraries.filter(({ isHidden }) => !isHidden);
  return (
    <View className="mt-section">
      <GroupHeading text={name} />
      <Text className="mt-2 mb-1 text-body text-foreground">
        {t`Your library, Search and Home show the checked ones on this device. At least one stays checked.`}
      </Text>
      {libraries.map((library) => (
        <CheckBox
          key={library.id}
          label={library.title}
          checked={!library.isHidden}
          disabled={!library.isHidden && shown.length === 1}
          onPress={() => {
            const { hiddenLibraries } = settings.state.getState();
            void run(
              settings.change(withLibraryHidden(hiddenLibraries, library, !library.isHidden)),
            );
          }}
        />
      ))}
    </View>
  );
}
