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
  wideClassName,
}: {
  readonly source: string;
  /** What a screen reader says, or nothing where the text beside it says the same. */
  readonly name: string;
  readonly className: string;
  /** The size of a cover that is wider than it is tall, where the room for it is square. */
  readonly wideClassName?: string;
}) {
  // Square until the image says otherwise.
  const [shape, setShape] = useState(1);
  return (
    <View
      className={`overflow-hidden rounded-xs ${shape > 1 ? (wideClassName ?? className) : className}`}
      style={{ aspectRatio: shape }}
    >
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
