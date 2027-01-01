import { type Href, Link } from "expo-router";
import { Pressable } from "react-native";

import { Text } from "./text.tsx";

export const looks = {
  primary: { button: "bg-primary", text: "text-primary-foreground" },
  secondary: { button: "bg-secondary", text: "text-foreground" },
};

/** A link that looks like a button. */
export function ButtonLink({
  href,
  text,
  look,
}: {
  readonly href: Href;
  readonly text: string;
  readonly look: keyof typeof looks;
}) {
  return (
    <Link href={href} asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={text}
        className={`min-h-12 justify-center self-start rounded-full px-6 py-2 active:opacity-80 ${looks[look].button}`}
      >
        <Text className={`text-lg ${looks[look].text}`}>{text}</Text>
      </Pressable>
    </Link>
  );
}
