import type { Medium } from "@soundfold/core";
import { mediumIcons } from "@soundfold/design";
import { libraryHeading } from "@soundfold/text";

import { Icon } from "#components/icon.tsx";
import { TabsTrigger } from "#components/ui/tabs.tsx";

/** The tab that shows one Medium. */
export function MediumTab({
  medium,
  isChosen,
}: {
  readonly medium: Medium;
  readonly isChosen: boolean;
}) {
  const { icon, chosen } = mediumIcons[medium];
  return (
    <TabsTrigger value={medium}>
      <Icon name={isChosen ? chosen : icon} className="size-5 shrink-0" />
      {libraryHeading(medium)}
    </TabsTrigger>
  );
}
