/** One ripple, in pixels. The `ripple` animation in styles.css moves by as much. */
const LENGTH = 40;
/** Longer than any progress line. */
const RIPPLES = 60;
// oxlint-disable-next-line lingui/no-unlocalized-strings -- A shape, which nobody reads.
const path = `M${-LENGTH} 12q${LENGTH / 4} -14 ${LENGTH / 2} 0${`t${LENGTH / 2} 0`.repeat(RIPPLES * 2)}`;

/** The shape of a Track. It ripples while playing and settles when paused. */
export function Wave({ playing, className }: { readonly playing: boolean; className: string }) {
  return (
    <svg
      data-slot="wave"
      width={LENGTH * RIPPLES}
      height={24}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      aria-hidden
      // The next ripple waits before the start of the line.
      className={`absolute inset-y-0 start-0 max-w-none overflow-visible animate-ripple motion-reduce:animate-none ${playing ? "running" : "paused"} ${className}`}
    >
      <path
        d={path}
        // The line keeps its width while the wave gets lower.
        vectorEffect="non-scaling-stroke"
        className={`origin-[0_12px] transition-transform duration-700 motion-reduce:transition-none ${playing ? "" : "scale-y-25"}`}
      />
    </svg>
  );
}
