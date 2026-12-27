import { type CoverSource, GLOW_REACH, lightReader, type Theme, unlit } from "@soundfold/design";
import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { useTheme } from "../settings/use-theme.ts";
import { Colors } from "./colors.tsx";
import { readPixels } from "./read-pixels.ts";

const lightOf = lightReader(readPixels);

/**
 * What a cover gives, in the theme that the page shows. Keeps the last cover's light until the next one
 * is ready, so that one melts into the other.
 */
export function useLight(cover: CoverSource | undefined) {
  const { id, address } = cover ?? {};
  const theme = useTheme();
  const [lights, setLights] = useState(unlit);
  useEffect(() => {
    let current = true;
    const lit = id === undefined || address === undefined ? unlit : lightOf({ id, address });
    void Promise.resolve(lit).then((next) => {
      if (current) setLights(next);
    });
    return () => {
      current = false;
    };
  }, [id, address]);
  return lights[theme];
}

const LightContext = createContext<typeof unlit.light | undefined>(undefined);

/**
 * Holds the light of a cover for each `Lit` inside it, so that one that opens later has it at once.
 * Without a cover, or with one whose colors can't be read, they keep the base palette.
 */
export function CoverLight({
  cover,
  children,
}: {
  readonly cover: CoverSource | undefined;
  readonly children: ReactNode;
}) {
  const light = useLight(cover);
  return <LightContext value={light}>{children}</LightContext>;
}

/** A part of the page that is lit by the cover: its background, and every theme color inside it. */
export function Lit({
  fillsWindow = false,
  drifting = false,
  className = "",
  children,
}: {
  /** Whether it is all there is to see, as the open player is. Only then can the background move. */
  readonly fillsWindow?: boolean;
  /** Whether the background moves, as it does while something plays. */
  readonly drifting?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const light = useContext(LightContext);
  const theme = useTheme();
  if (!light) throw new Error("Lit needs a CoverLight around it.");
  return (
    <Colors colors={light.colors} className={`relative isolate bg-background ${className}`}>
      <Backdrop
        image={light.backdrop}
        theme={theme}
        fillsWindow={fillsWindow}
        drifting={drifting}
      />
      {children}
    </Colors>
  );
}

/**
 * The colors of the cover that lights this part of the page, glowing outwards from it. Its parent is as
 * large as the cover, and `isolate`. Keep text clear of it.
 */
export function CoverGlow() {
  const light = useContext(LightContext);
  if (light?.glow === undefined) return null;
  return (
    <img
      src={light.glow}
      // oxlint-disable-next-line react/jsx-no-literals -- Empty, because there is nothing to read out.
      alt=""
      data-slot="glow"
      style={{ "--reach": `${-100 * GLOW_REACH}%`, "--size": `${100 + 200 * GLOW_REACH}%` }}
      className="pointer-events-none absolute start-(--reach) top-(--reach) -z-10 size-(--size) max-w-none contrast-more:hidden forced-colors:hidden"
    />
  );
}

interface Layer {
  readonly key: number;
  readonly image: string | undefined;
  readonly theme: Theme;
  readonly melts: boolean;
}

/** The background. Each new image fades in over the last one, which then goes. */
function Backdrop({
  image,
  theme,
  fillsWindow,
  drifting,
}: {
  readonly image: string | undefined;
  readonly theme: Theme;
  readonly fillsWindow: boolean;
  readonly drifting: boolean;
}) {
  const [layers, setLayers] = useState<ReadonlyArray<Layer>>([
    // It is there at once, like the text on it.
    { key: 0, image, theme, melts: false },
  ]);
  const top = layers.at(-1);
  if (top && (top.image !== image || top.theme !== theme)) {
    // Text changes at once when the page goes from light to dark, so the background must too.
    setLayers([...layers, { key: top.key + 1, image, theme, melts: top.theme === theme }]);
  }

  return (
    // When a device asks for more contrast, only the plain color is left.
    <div
      aria-hidden
      data-slot="backdrop"
      className={`${fillsWindow ? "fixed" : "absolute"} inset-0 -z-10 overflow-hidden contrast-more:hidden forced-colors:hidden`}
    >
      {/* Larger than what it lights, so that its edges stay out of sight while it drifts. */}
      <div
        className={`absolute -inset-[15%] ${fillsWindow ? `animate-drift motion-reduce:animate-none ${drifting && image !== undefined ? "running" : "paused"}` : ""}`}
      >
        {layers.map(({ key, image: source, melts }) => (
          <BackdropLayer key={key} order={key} image={source} melts={melts} setLayers={setLayers} />
        ))}
      </div>
    </div>
  );
}

const meltClassName = "animate-in duration-1000 fade-in motion-reduce:duration-0";

function BackdropLayer({
  order,
  image,
  melts,
  setLayers,
}: {
  readonly order: number;
  readonly image: string | undefined;
  readonly melts: boolean;
  readonly setLayers: Dispatch<SetStateAction<ReadonlyArray<Layer>>>;
}) {
  const layer = useRef<HTMLImageElement & HTMLDivElement>(null);
  useEffect(() => {
    // Not onAnimationEnd: Chromium sometimes leaves it out when reduced motion makes the fade instant.
    const fades = layer.current?.getAnimations().map(({ finished }) => finished) ?? [];
    Promise.all(fades).then(
      () => setLayers((all) => all.filter(({ key }) => key >= order)),
      () => {}, // The layer went before it had faded in.
    );
  }, [order, setLayers]);

  const className = `absolute inset-0 size-full bg-background ${melts ? meltClassName : ""}`;
  return image === undefined ? (
    <div ref={layer} className={className} />
  ) : (
    // oxlint-disable-next-line react/jsx-no-literals -- Empty, because there is nothing to read out.
    <img ref={layer} src={image} alt="" className={className} />
  );
}
