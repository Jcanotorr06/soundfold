import { useLingui } from "@lingui/react/macro";
import { accountOf, deviceNameOf } from "@soundfold/core";
import { mediumIcons } from "@soundfold/design";
import { replayGainText, speechText, themeText } from "@soundfold/text";
import { useId } from "react";

import { Icon } from "#components/icon.tsx";
import { Switch } from "#components/ui/switch.tsx";

import { SourceRow } from "../sources/source-row.tsx";
import { useSource } from "../sources/use-source.ts";
import { defaultDeviceName } from "../start-up.ts";
import { givesWayClassName, Group, LinkRow, SettingsFrame } from "./settings-parts.tsx";
import { useChange } from "./use-change.ts";
import { useSetting } from "./use-setting.ts";

const version = import.meta.env.SOUNDFOLD_VERSION;

export function SettingsPage() {
  const { t } = useLingui();
  const theme = useSetting((state) => state.theme);
  const reduceMotion = useSetting((state) => state.reduceMotion);
  const deviceName = useSetting((state) => deviceNameOf(state, defaultDeviceName));
  const hasMusic = useSource("music", accountOf).state !== undefined;
  const hasSpoken = useSource("books-and-shows", accountOf).state !== undefined;
  const themeName = themeText(theme);
  return (
    <SettingsFrame name={t`Settings`} isTop>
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
          start="browser"
          name={t`Device name`}
          value={deviceName}
        />
      </Group>
      {(hasMusic || hasSpoken) && (
        <Group name={t`Playback`}>
          {hasMusic && <MusicRow />}
          {hasSpoken && <SpokenRows />}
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

function SpokenRows() {
  const { t } = useLingui();
  const change = useChange();
  const [control, name, about] = [useId(), useId(), useId()];
  const books = speechText(
    useSetting((state) => state.bookSpeed),
    useSetting((state) => state.bookBackSeconds),
    useSetting((state) => state.bookForwardSeconds),
  );
  const shows = speechText(
    useSetting((state) => state.showSpeed),
    useSetting((state) => state.showBackSeconds),
    useSetting((state) => state.showForwardSeconds),
  );
  const goesBack = useSetting((state) => state.goBackOnResume);
  return (
    <>
      <LinkRow
        to="/settings/books"
        start={mediumIcons.audiobook.icon}
        name={t`Books`}
        value={books.shown}
        spokenValue={books.spoken}
      />
      <LinkRow
        to="/settings/shows"
        start={mediumIcons.podcast.icon}
        name={t`Shows`}
        value={shows.shown}
        spokenValue={shows.spoken}
      />
      <label htmlFor={control} className="flex min-h-16 items-center gap-4 py-2.5 text-body">
        <Icon name="arrowUUpLeft" className={`size-6 text-muted-foreground ${givesWayClassName}`} />
        <span className="min-w-0 grow">
          <span id={name} className="block">
            {t`Go back a little when resuming`}
          </span>
          <span id={about} className="block text-caption text-muted-foreground">
            {t`10 s after a minute away, 30 s after an hour`}
          </span>
        </span>
        <Switch
          id={control}
          aria-labelledby={name}
          aria-describedby={about}
          checked={goesBack}
          onCheckedChange={(checked) => change({ goBackOnResume: checked })}
        />
      </label>
    </>
  );
}
