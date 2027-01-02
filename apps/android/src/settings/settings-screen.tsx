import { useLingui } from "@lingui/react/macro";
import { accountOf, deviceNameOf } from "@soundfold/core";
import { mediumIcons } from "@soundfold/design";
import { replayGainText, speechText, themeText } from "@soundfold/text";
import Constants from "expo-constants";

import { DownloadsRow } from "../downloads/downloads-screen.tsx";
import { SourceRow } from "../sources/source-row.tsx";
import { useSource } from "../sources/use-source.ts";
import { defaultDeviceName } from "../start-up.ts";
import { Group, LinkRow, SettingsFrame, SwitchRow } from "./settings-parts.tsx";
import { useChange } from "./use-change.ts";
import { useSetting } from "./use-setting.ts";

export function SettingsScreen() {
  const { t } = useLingui();
  const theme = useSetting((state) => state.theme);
  const reduceMotion = useSetting((state) => state.reduceMotion);
  const deviceName = useSetting((state) => deviceNameOf(state, defaultDeviceName));
  const hasMusic = useSource("music", accountOf).state !== undefined;
  const hasSpoken = useSource("books-and-shows", accountOf).state !== undefined;
  const themeName = themeText(theme);
  const version = Constants.expoConfig?.version ?? "";
  return (
    <SettingsFrame name={t`Settings`}>
      <Group name={t`Sources`} isRaised>
        <SourceRow kind="music" />
        <SourceRow kind="books-and-shows" />
      </Group>
      <Group name={t`This device`}>
        <LinkRow
          to="/settings/appearance"
          start="palette"
          name={t`Appearance`}
          value={reduceMotion === "always" ? t`${themeName} · Reduced motion` : themeName}
        />
        <LinkRow
          to="/settings/device-name"
          start="deviceMobile"
          name={t`Device name`}
          value={deviceName}
        />
        <DownloadsRow />
      </Group>
      {(hasMusic || hasSpoken) && (
        <Group name={t`Playback`}>
          {hasMusic && <MusicRow />}
          {hasSpoken && <BooksRow />}
          {hasSpoken && <ShowsRow />}
          {hasSpoken && <GoBackRow />}
        </Group>
      )}
      <Group name={t`Support`}>
        <LinkRow to="/settings/diagnostics" start="pulse" name={t`Diagnostics`} />
        <LinkRow to="/settings/about" start="info" name={t`About`} value={t`Version ${version}`} />
      </Group>
    </SettingsFrame>
  );
}

function MusicRow() {
  const { t } = useLingui();
  const replayGain = useSetting((state) => state.replayGain);
  return (
    <LinkRow
      to="/settings/music"
      start={mediumIcons.music.icon}
      name={t`Music`}
      value={replayGainText(replayGain)}
    />
  );
}

function BooksRow() {
  const { t } = useLingui();
  const { shown, spoken } = speechText(
    useSetting((state) => state.bookSpeed),
    useSetting((state) => state.bookBackSeconds),
    useSetting((state) => state.bookForwardSeconds),
  );
  return (
    <LinkRow
      to="/settings/books"
      start={mediumIcons.audiobook.icon}
      name={t`Books`}
      value={shown}
      spokenValue={spoken}
    />
  );
}

function ShowsRow() {
  const { t } = useLingui();
  const { shown, spoken } = speechText(
    useSetting((state) => state.showSpeed),
    useSetting((state) => state.showBackSeconds),
    useSetting((state) => state.showForwardSeconds),
  );
  return (
    <LinkRow
      to="/settings/shows"
      start={mediumIcons.podcast.icon}
      name={t`Shows`}
      value={shown}
      spokenValue={spoken}
    />
  );
}

function GoBackRow() {
  const { t } = useLingui();
  const change = useChange();
  return (
    <SwitchRow
      icon="arrowUUpLeft"
      name={t`Go back a little when resuming`}
      about={t`10 s after a minute away, 30 s after an hour`}
      hint={t`10 seconds after a minute away, 30 seconds after an hour`}
      checked={useSetting((state) => state.goBackOnResume)}
      onChange={(goBackOnResume) => change({ goBackOnResume })}
    />
  );
}
