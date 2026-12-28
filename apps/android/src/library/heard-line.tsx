import { View } from "react-native";

/** How far an unfinished Book or Episode is, from 0 to 1. The words beside it say the same. */
export const HeardLine = ({
  share,
  className,
}: {
  readonly share: number;
  readonly className: string;
}) => (
  <View className={`${className} h-1 overflow-hidden rounded-full bg-secondary`}>
    <View className="h-1 bg-primary" style={{ width: `${share * 100}%` }} />
  </View>
);
