import { useLingui } from "@lingui/react/macro";
import type { Settings } from "@soundfold/core";
import { basePalette, type Theme } from "@soundfold/design";
import { themeText } from "@soundfold/text";
import { useId } from "react";

import { RadioGroup, RadioGroupCard } from "#components/ui/radio-group.tsx";

import { Choice, SettingsFrame } from "./settings-parts.tsx";
import { useChange } from "./use-change.ts";
import { useSetting } from "./use-setting.ts";

const themes: ReadonlyArray<Settings["theme"]> = ["device", "light", "dark"];

export function AppearancePage() {
  const { t } = useLingui();
  const change = useChange();
  const heading = useId();
  const theme = useSetting((state) => state.theme);
  const reduceMotion = useSetting((state) => state.reduceMotion);
  return (
    <SettingsFrame name={t`Appearance`}>
      <section className="@container mt-section">
        <h2 id={heading} className="mb-2 text-caption text-muted-foreground">
          {t`Theme`}
        </h2>
        <RadioGroup<Settings["theme"]>
          variant="cards"
          aria-labelledby={heading}
          value={theme}
          onValueChange={(chosen) => change({ theme: chosen })}
        >
          {themes.map((one) => (
            <RadioGroupCard key={one} value={one}>
              <ThemePreview theme={one} />
              {themeText(one)}
            </RadioGroupCard>
          ))}
        </RadioGroup>
      </section>
      <Choice
        name={t`Reduce motion`}
        value={reduceMotion}
        options={[
          { value: "device", label: t`Follow the device` },
          { value: "always", label: t`Always on` },
        ]}
        onChange={(value) => change({ reduceMotion: value })}
      />
    </SettingsFrame>
  );
}

/** A tiny page in the colors of a theme, or in both when the device chooses. */
function ThemePreview({ theme }: { readonly theme: Settings["theme"] }) {
  const half = useId();
  return (
    <svg
      viewBox="0 0 66 76"
      aria-hidden
      className="w-16.5 @max-[18rem]:w-8 shrink-0 rounded-lg ring-1 ring-input forced-color-adjust-none"
    >
      <clipPath id={half}>
        <path d="M66 0v76H0z" />
      </clipPath>
      {theme !== "dark" && <PreviewPage theme="light" />}
      {theme !== "light" && (
        <g clipPath={theme === "device" ? `url(#${half})` : undefined}>
          <PreviewPage theme="dark" />
        </g>
      )}
    </svg>
  );
}

function PreviewPage({ theme }: { readonly theme: Theme }) {
  const { background, mutedForeground, primary } = basePalette[theme];
  return (
    <>
      <path fill={background} d="M0 0h66v76H0z" />
      <rect x="9" y="13" width="35" height="9" rx="4.5" fill={mutedForeground} />
      <rect x="9" y="29" width="48" height="6" rx="3" fill={mutedForeground} />
      <rect x="9" y="42" width="22" height="6" rx="3" fill={primary} />
    </>
  );
}
