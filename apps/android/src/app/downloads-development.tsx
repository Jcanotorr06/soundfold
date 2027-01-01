import { Redirect } from "expo-router";

import { DownloadsDevelopmentScreen } from "../downloads/downloads-development-screen.tsx";

export default function DownloadsDevelopmentRoute() {
  if (process.env.EXPO_PUBLIC_DOWNLOADS_DEVELOPMENT !== "1") return <Redirect href="/" />;
  return <DownloadsDevelopmentScreen />;
}
