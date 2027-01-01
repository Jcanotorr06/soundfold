import { Text as NativeText, type TextProps, useWindowDimensions } from "react-native";

/**
 * Text in Soundfold's typefaces, which Android would otherwise need on every text. At large text sizes,
 * Android 14 and later make letters grow more than their lines. The tail of a "y" then reaches past the
 * last line, and React Native cuts it off unless the overflow is visible.
 */
export function Text({ className = "", ...props }: TextProps) {
  return <NativeText className={`overflow-visible font-sans ${className}`} {...props} />;
}

/**
 * The title of an item in a list, a row or on Home, or who made it. It gets one line and is cut off, so
 * that a long one doesn't change the layout. The item's page, its menu or the player shows it whole, and
 * the button around it needs a label that says it whole. At larger text sizes it wraps.
 */
export function Name(props: TextProps) {
  const { fontScale } = useWindowDimensions();
  return <Text {...(fontScale > 1 ? {} : { numberOfLines: 1 })} {...props} />;
}
