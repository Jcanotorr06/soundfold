import { Redirect } from "expo-router";

import { NoticesScreen } from "../../shell/notices-screen.tsx";

export default function NoticesRoute() {
  if (process.env.EXPO_PUBLIC_NOTICES !== "1") return <Redirect href="/" />;
  return <NoticesScreen />;
}
