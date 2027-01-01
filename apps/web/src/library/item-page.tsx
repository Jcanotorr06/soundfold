import type { ReactNode } from "react";

import { Colors } from "../cover-light/colors.tsx";
import { useLight } from "../cover-light/cover-light.tsx";
import { PageHeading } from "../shell/page.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { type LibraryKind, useCoverSource } from "./use-library.ts";

/**
 * The page of one item, such as an album. It fades from the color of its own cover, whatever is playing,
 * and its main button matches. With a grey cover, or one that can't be read, it is neutral. So is the
 * page of something that only borrows a cover.
 */
export function ItemPage({
  name,
  coverId,
  library,
  colorless = false,
  intro,
  about,
  wide = false,
  children,
}: {
  readonly name: string;
  readonly coverId: string | undefined;
  readonly library?: LibraryKind;
  /** Whether the cover isn't its own. */
  readonly colorless?: boolean;
  readonly intro?: string | undefined;
  /** A line or two about the item, and its main buttons. */
  readonly about: ReactNode;
  /** For covers side by side, which can fill more of the window than text can. */
  readonly wide?: boolean;
  /** What is in it. */
  readonly children: ReactNode;
}) {
  const { item } = useLight(useCoverSource(colorless ? undefined : coverId, library));
  const width = wide ? "max-w-6xl" : "max-w-3xl";
  return (
    <main className="wrap-anywhere">
      <Colors colors={item?.button ?? {}} className="relative isolate">
        <div
          data-slot="fade"
          style={{ "--fade": item?.fade ?? "transparent" }}
          className="absolute inset-0 -z-10 bg-linear-to-b/srgb from-(--fade) from-25% to-background transition-[--fade] duration-1000 motion-reduce:transition-none contrast-more:hidden forced-colors:hidden"
        />
        <div className={`mx-auto px-gutter pt-16 pb-section ${width}`}>
          <div className="mb-8 w-72 max-w-full">
            <LibraryCover coverId={coverId} library={library} />
          </div>
          <PageHeading name={name} intro={intro} />
          {about}
        </div>
      </Colors>
      <div className={`mx-auto px-gutter pb-16 ${width}`}>{children}</div>
    </main>
  );
}
