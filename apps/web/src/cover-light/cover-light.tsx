import {
  colorVariables,
  type CoverSource,
  GLOW_REACH,
  lightReader,
  unlit,
} from "@soundfold/design";
import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useTheme } from "../settings/use-theme.ts";
import { readPixels } from "./read-pixels.ts";

const lightOf = lightReader(readPixels);

/** Keeps the last cover's light until the next one is ready, so that one melts into the other. */
function useLitScreen(cover: CoverSource | undefined) {
  const { id, address } = cover ?? {};
  const theme = useTheme();
  const [screens, setScreens] = useState(unlit);
  useEffect(() => {
    let current = true;
    const lit = id === undefined || address === undefined ? unlit : lightOf({ id, address });
    void Promise.resolve(lit).then((next) => {
      if (current) setScreens(next);
    });
    return () => {
      current = false;
    };
  }, [id, address]);
  return screens[theme];
}

/**
 * Lights the whole page from a cover: the background, and every theme color. Without a cover, or with
 * one whose colors can't be read, the page keeps the base palette. Show one at a time.
 */
export function CoverLight({
  cover,
  drifting,
}: {
  readonly cover: CoverSource | undefined;
  /** Whether the background moves, as it does while something plays. */
  readonly drifting: boolean;
}) {
  const { colors, backdrop } = useLitScreen(cover);
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    const variables = Object.entries(colorVariables(colors));
    for (const [name, color] of variables) style.setProperty(name, color);
    return () => {
      for (const [name] of variables) style.removeProperty(name);
    };
  }, [colors]);
  return <Backdrop image={backdrop} drifting={drifting} />;
}

/**
 * The cover's colors, glowing outwards from it. Its parent is as large as the cover, and `isolate`. Keep
 * text clear of it.
 */
export function CoverGlow({ cover }: { readonly cover: CoverSource | undefined }) {
  const { glow } = useLitScreen(cover);
  if (glow === undefined) return null;
  return (
    <img
      src={glow}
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
}

/** The background. Each new image fades in over the last one, which then goes. */
function Backdrop({
  image,
  drifting,
}: {
  readonly image: string | undefined;
  readonly drifting: boolean;
}) {
  const [layers, setLayers] = useState<ReadonlyArray<Layer>>([{ key: 0, image }]);
  const top = layers.at(-1);
  if (top && top.image !== image) setLayers([...layers, { key: top.key + 1, image }]);

  return (
    // When a device asks for more contrast, only the page's plain color is left.
    <div
      aria-hidden
      data-slot="backdrop"
      className="fixed inset-0 -z-10 overflow-hidden contrast-more:hidden forced-colors:hidden"
    >
      {/* Larger than the page, so that its edges stay out of sight while it drifts. */}
      <div
        className={`absolute -inset-[15%] animate-drift motion-reduce:animate-none ${drifting && image !== undefined ? "running" : "paused"}`}
      >
        {layers.map(({ key, image: source }) => (
          <BackdropLayer key={key} order={key} image={source} setLayers={setLayers} />
        ))}
      </div>
    </div>
  );
}

function BackdropLayer({
  order,
  image,
  setLayers,
}: {
  readonly order: number;
  readonly image: string | undefined;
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

  const className =
    "absolute inset-0 size-full animate-in bg-background duration-1000 fade-in motion-reduce:duration-0";
  return image === undefined ? (
    <div ref={layer} className={className} />
  ) : (
    // oxlint-disable-next-line react/jsx-no-literals -- Empty, because there is nothing to read out.
    <img ref={layer} src={image} alt="" className={className} />
  );
}
