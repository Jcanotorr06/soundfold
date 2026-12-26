import { Redirect } from "expo-router";

import { PlayerDevelopmentScreen } from "../playback/player-development-screen.tsx";

export default function PlayerDevelopmentRoute() {
  if (process.env.EXPO_PUBLIC_PLAYER_DEVELOPMENT !== "1") return <Redirect href="/" />;
  return <PlayerDevelopmentScreen />;
}
