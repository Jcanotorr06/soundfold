import { archesPath } from "@soundfold/design";

/** The path is drawn this wide, and then stretched. */
const WIDTH = 1000;

/** The shape of a Book: one arch per Chapter. It keeps still. */
export function Arches({
  chapters,
  total,
  className,
}: {
  readonly chapters: ReadonlyArray<{ readonly startSeconds: number }>;
  /** How long the Book is, in seconds. */
  readonly total: number;
  readonly className: string;
}) {
  const starts = chapters.map(({ startSeconds }) => startSeconds);
  return (
    <svg
      data-slot="arches"
      viewBox={`0 0 ${WIDTH} 24`}
      preserveAspectRatio="none"
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      aria-hidden
      className={`absolute inset-0 size-full ${className}`}
    >
      {/* The line keeps its width while the arches are stretched. */}
      <path d={archesPath(starts, total, WIDTH)} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
