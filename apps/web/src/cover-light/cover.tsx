import { cn } from "cn";
import { useState } from "react";

/**
 * A cover, always whole. Give it a height, and its width follows from its shape. The faint edge keeps a
 * white cover visible on a white page.
 */
export function Cover({
  source,
  name,
  className,
  wideClassName,
}: {
  readonly source: string;
  /** What a screen reader says, or nothing where the text beside it says the same. */
  readonly name: string;
  readonly className: string;
  /** The size of a cover that is wider than it is tall, where the room for it is square. */
  readonly wideClassName?: string;
}) {
  const [wide, setWide] = useState(false);
  return (
    <img
      src={source}
      alt={name}
      className={cn(
        "w-auto max-w-none rounded-xs outline -outline-offset-1 outline-cover-edge",
        wide ? (wideClassName ?? className) : className,
      )}
      onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
        setWide(naturalWidth > naturalHeight)
      }
    />
  );
}
