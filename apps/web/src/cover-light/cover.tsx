import { cn } from "cn";

/**
 * A cover, always whole. Give it a height, and its width follows from its shape. The faint edge keeps a
 * white cover visible on a white page.
 */
export function Cover({
  source,
  name,
  className,
}: {
  readonly source: string;
  /** What a screen reader says, or nothing where the text beside it says the same. */
  readonly name: string;
  readonly className: string;
}) {
  return (
    <img
      src={source}
      alt={name}
      className={cn(
        "w-auto max-w-none rounded-xs outline -outline-offset-1 outline-cover-edge",
        className,
      )}
    />
  );
}
