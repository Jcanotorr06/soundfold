import { Trans } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";

import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";

export const GoToBookItem = ({ bookId }: { readonly bookId: string }) => (
  <DropdownMenuItem render={<Link to="/library/books/$bookId" params={{ bookId }} />}>
    <Trans>Go to Book</Trans>
  </DropdownMenuItem>
);
