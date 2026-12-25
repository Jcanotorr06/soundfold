import { Text as NativeText, type TextProps } from "react-native";

/** Text in Soundfold's typeface, which Android would otherwise need on every text. */
export function Text({ className = "", ...props }: TextProps) {
  return <NativeText className={`font-sans ${className}`} {...props} />;
}
