import { swellsPath } from "@soundfold/design";

/** The path is drawn this wide, and then stretched. */
const WIDTH = 1000;
const path = swellsPath(WIDTH);

/** The shape of an Episode. It keeps still. */
export const Swells = ({ className }: { readonly className: string }) => (
  <svg
    data-slot="swells"
    viewBox={`0 0 ${WIDTH} 24`}
    preserveAspectRatio="none"
    fill="none"
    stroke="currentColor"
    strokeLinejoin="round"
    aria-hidden
    className={`absolute inset-0 size-full ${className}`}
  >
    {/* The line keeps its width while the swells are stretched. */}
    <path d={path} vectorEffect="non-scaling-stroke" />
  </svg>
);
