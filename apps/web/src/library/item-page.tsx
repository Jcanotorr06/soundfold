import type { ReactNode } from "react";

import { Colors } from "../cover-light/colors.tsx";
import { useLight } from "../cover-light/cover-light.tsx";
import { PageHeading } from "../shell/page.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useCoverSource } from "./use-music-library.ts";

/**
 * The page of one item, such as an album. It fades from the color of its own cover, whatever is playing,
 * and its main button matches. With a grey cover, or one that can't be read, it is neutral.
 */
export function ItemPage({
  name,
  coverId,
  intro,
  about,
  children,
}: {
  readonly name: string;
  readonly coverId: string | undefined;
  readonly intro?: string | undefined;
  /** A line or two about the item, and its main buttons. */
  readonly about: ReactNode;
  /** What is in it. */
  readonly children: ReactNode;
}) {
  const { item } = useLight(useCoverSource(coverId));
  return (
    <main className="wrap-anywhere">
      <Colors colors={item?.button ?? {}} className="relative isolate">
        <div
          data-slot="fade"
          style={{ "--fade": item?.fade ?? "transparent" }}
          className="absolute inset-0 -z-10 bg-linear-to-b/srgb from-(--fade) from-25% to-background transition-[--fade] duration-1000 motion-reduce:transition-none contrast-more:hidden forced-colors:hidden"
        />
        <div className="mx-auto max-w-3xl px-gutter pt-16 pb-section">
          <div className="mb-8 w-72 max-w-full">
            <LibraryCover coverId={coverId} />
          </div>
          <PageHeading name={name} intro={intro} />
          {about}
        </div>
      </Colors>
      <div className="mx-auto max-w-3xl px-gutter pb-16">{children}</div>
    </main>
  );
}
