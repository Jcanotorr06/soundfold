import { type Medium, mediumOfKind } from "@soundfold/core";
import { MARK_WIDTH, markPaths } from "@soundfold/design";
import { kindText } from "@soundfold/text";

/** What an item of a mixed list is, in words, after the small shape of its Medium. */
export function KindLine({
  kind,
  more,
  share,
}: {
  readonly kind: keyof typeof mediumOfKind;
  /** What comes after the kind, such as who made it. */
  readonly more: string;
  readonly share?: number;
}) {
  return (
    <>
      <MediumMark medium={mediumOfKind[kind]} share={share} />
      {kindText(kind, more)}
    </>
  );
}

/**
 * The shape of a Medium, small enough for a line of text. What was heard is in the main color. The words
 * beside it say which Medium it is, so a screen reader leaves it out.
 */
function MediumMark({
  medium,
  share = 0,
}: {
  readonly medium: Medium;
  /** How much of it was heard, from 0 to 1. */
  readonly share?: number | undefined;
}) {
  return (
    <span
      aria-hidden
      data-slot="mark"
      data-medium={medium}
      className="relative me-1.5 inline-block h-3 w-6.5 align-[-0.1em]"
      style={{ "--played": `${share * 100}%` }}
    >
      <Shape
        medium={medium}
        className="stroke-3 text-input [clip-path:inset(0_0_0_var(--played))]"
      />
      {share > 0 && (
        <Shape
          medium={medium}
          className="stroke-5 text-primary [clip-path:inset(0_calc(100%-var(--played))_0_0)]"
        />
      )}
    </span>
  );
}

const Shape = ({ medium, className }: { readonly medium: Medium; readonly className: string }) => (
  <svg
    viewBox={`0 0 ${MARK_WIDTH} 24`}
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={`absolute inset-0 size-full ${className}`}
  >
    <path d={markPaths[medium]} />
  </svg>
);
