import { Text as NativeText, type TextProps } from "react-native";

/**
 * Text in Soundfold's typefaces, which Android would otherwise need on every text. At large text sizes,
 * Android 14 and later make letters grow more than their lines. The tail of a "y" then reaches past the
 * last line, and React Native cuts it off unless the overflow is visible.
 */
export function Text({ className = "", ...props }: TextProps) {
  return <NativeText className={`overflow-visible font-sans ${className}`} {...props} />;
}
