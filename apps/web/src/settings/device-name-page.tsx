import { Trans, useLingui } from "@lingui/react/macro";
import { deviceNameOf, MOST_DEVICE_NAME, namedAs } from "@soundfold/core";
import { useId, useState } from "react";

import { defaultDeviceName } from "../start-up.ts";
import { SettingsFrame } from "./settings-parts.tsx";
import { useChange } from "./use-change.ts";
import { useSetting } from "./use-setting.ts";

export function DeviceNamePage() {
  const { t } = useLingui();
  const change = useChange();
  const intro = useId();
  const name = useSetting((state) => deviceNameOf(state, defaultDeviceName));
  /** What is typed, until it is done. */
  const [typed, setTyped] = useState<string>();
  const finish = () => {
    if (typed === undefined) return;
    setTyped(undefined);
    change(namedAs(typed, defaultDeviceName));
  };
  return (
    <SettingsFrame name={t`Device name`}>
      <p id={intro} className="mt-section text-body">
        <Trans>
          Navidrome and your other devices show who played last by this name. Give each device its
          own.
        </Trans>
      </p>
      <input
        aria-label={t`Device name`}
        aria-describedby={intro}
        className="mt-5 min-h-12 w-full rounded-xl border border-input bg-background px-3 py-2 text-body focus-visible:outline-2 focus-visible:outline-ring"
        autoComplete="off"
        maxLength={MOST_DEVICE_NAME}
        value={typed ?? name}
        onChange={({ target }) => setTyped(target.value)}
        onBlur={finish}
        onKeyDown={({ key }) => {
          if (key === "Enter") finish();
        }}
      />
    </SettingsFrame>
  );
}
