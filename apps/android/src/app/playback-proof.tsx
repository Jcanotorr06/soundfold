import { Trans, useLingui } from "@lingui/react/macro";
import { Redirect } from "expo-router";
import { Pressable, ScrollView } from "react-native";

import { Text } from "../components/text.tsx";
import { usePlaybackProof } from "../playback/playback-proof.ts";
import { useProofCommands } from "../playback/use-proof-commands.ts";

export default function PlaybackProofRoute() {
  if (process.env.EXPO_PUBLIC_PLAYBACK_PROOF !== "1") return <Redirect href="/" />;
  return <PlaybackProofScreen />;
}

function PlaybackProofScreen() {
  const { t } = useLingui();
  const playback = usePlaybackProof();
  const commands = useProofCommands();
  const localActions = [
    { label: t`Play generated Track`, run: commands.playPlain },
    { label: t`Play Track with ReplayGain`, run: commands.playWithGain },
    { label: t`Play two-file Book`, run: commands.playBook },
    ...(playback.isBook
      ? [{ label: t`Seek into the second file`, run: commands.seekIntoBook }]
      : []),
    { label: t`Pause`, run: commands.pause },
  ];
  const networkActions = [
    { label: t`Play network test Track`, run: commands.playNetwork },
    { label: t`Play gapless FLAC`, run: () => commands.playGapless("flac") },
    { label: t`Play gapless MP3`, run: () => commands.playGapless("mp3") },
    { label: t`Play gapless Opus`, run: () => commands.playGapless("opus") },
    { label: t`Play gapless AAC`, run: () => commands.playGapless("m4a") },
    ...(playback.failed ? [{ label: t`Try again`, run: commands.retry }] : []),
  ];
  const position = Math.floor(playback.position);
  const duration = Math.round(playback.duration);

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-3 px-gutter pt-safe-offset-16 pb-safe-offset-16"
    >
      <Text accessibilityRole="header" className="text-heading text-foreground">
        <Trans>Playback proof</Trans>
      </Text>
      <ProofActions actions={localActions} />
      {playback.title && (
        <>
          <Text className="text-xl text-foreground">{playback.title}</Text>
          <Text className="text-lg text-muted-foreground">
            {playback.isPlaying ? <Trans>Playing</Trans> : <Trans>Paused</Trans>}
          </Text>
          <Text className="text-lg text-muted-foreground">
            <Trans>
              {position} of {duration} seconds
            </Trans>
          </Text>
        </>
      )}
      {(commands.failed || playback.failed) && (
        <Text accessibilityRole="alert" className="text-lg text-foreground">
          <Trans>Playback could not start or continue.</Trans>
        </Text>
      )}
      {playback.reconnecting && (
        <Text accessibilityRole="alert" className="text-lg text-foreground">
          <Trans>Reconnecting…</Trans>
        </Text>
      )}
      <ProofActions actions={networkActions} />
    </ScrollView>
  );
}

function ProofActions({ actions }: { actions: ReadonlyArray<{ label: string; run: () => void }> }) {
  return (
    <>
      {actions.map(({ label, run }) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          accessibilityLabel={label}
          className="min-h-12 justify-center rounded-lg bg-card px-4 py-2"
          onPress={run}
        >
          <Text className="text-lg text-foreground">{label}</Text>
        </Pressable>
      ))}
    </>
  );
}
