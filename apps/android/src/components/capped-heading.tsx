import { type TextProps, useWindowDimensions } from "react-native";

import { Text } from "./text.tsx";

/**
 * The smaller heading of a screen that Settings or the welcome opens. At large text, it stops growing
 * before "Audiobookshelf" would break.
 */
export function CappedHeading({ className = "", ...props }: TextProps) {
  const { width } = useWindowDimensions();
  return (
    <Text
      accessibilityRole="header"
      maxFontSizeMultiplier={Math.max(1, (width * 0.11) / 32)}
      className={`text-heading text-foreground ${className}`}
      {...props}
    />
  );
}
