import { Redirect } from "expo-router";

import { LibraryMeasurementsScreen } from "../library/library-measurements.tsx";

export default function LibraryMeasurementsRoute() {
  if (process.env.EXPO_PUBLIC_LIBRARY_MEASUREMENTS !== "1") return <Redirect href="/" />;
  return <LibraryMeasurementsScreen />;
}
