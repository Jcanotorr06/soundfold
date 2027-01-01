import { Redirect } from "expo-router";

import { CoverLightScreen } from "../cover-light/cover-light-screen.tsx";

export default function CoverLightRoute() {
  if (process.env.EXPO_PUBLIC_COVER_LIGHT !== "1") return <Redirect href="/" />;
  return <CoverLightScreen />;
}
