import { Trans } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";

import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";

export const GoToShowItem = ({ showId }: { readonly showId: string }) => (
  <DropdownMenuItem render={<Link to="/library/shows/$showId" params={{ showId }} />}>
    <Trans>Go to Show</Trans>
  </DropdownMenuItem>
);
