import { useState } from "react";
import { Image, View } from "react-native";

/**
 * A cover, always whole. Give it a height, and its width follows from its shape. The faint edge keeps a
 * white cover visible on a white screen.
 */
export function Cover({
  source,
  name,
  className,
}: {
  readonly source: string;
  /** What a screen reader says, or nothing where the text beside it says the same. */
  readonly name: string;
  readonly className: string;
}) {
  // Square until the image says otherwise.
  const [shape, setShape] = useState(1);
  return (
    <View className={`overflow-hidden rounded-xs ${className}`} style={{ aspectRatio: shape }}>
      <Image
        source={{ uri: source }}
        accessible={name !== ""}
        accessibilityLabel={name}
        className="size-full"
        onLoad={({ nativeEvent: { source: image } }) => setShape(image.width / image.height)}
      />
      <View className="absolute inset-0 rounded-xs border border-cover-edge" />
    </View>
  );
}
