import type { Medium } from "@soundfold/core";
import { type IconName, mediumIcons, spacing } from "@soundfold/design";
import { libraryHeading } from "@soundfold/text";
import { useIsFocused } from "expo-router";
import { type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { Pressable, ScrollView, type ScrollViewInstance, View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { Text } from "../components/text.tsx";

const looks = {
  // Drawn smaller than the area that responds to a tap. One line at the normal text size fills its
  // height, so that it grows with any larger text.
  filled: {
    rowClassName: "gap-2 px-gutter",
    className: "min-h-9 rounded-full px-4 py-1.5",
    chosen: {
      className: "bg-primary",
      textClassName: "text-primary-foreground",
      iconColor: "--primary-foreground",
    },
    other: {
      className: "bg-secondary",
      textClassName: "text-foreground",
      iconColor: "--foreground",
    },
  },
  // For tabs inside a tab. With the padding of the first one, its word starts where the screen does.
  underline: {
    rowClassName: "px-4",
    className: "min-h-12 border-b-2 px-2 py-2",
    chosen: {
      className: "border-primary",
      textClassName: "font-bold text-foreground",
      iconColor: "--foreground",
    },
    other: {
      className: "border-transparent",
      textClassName: "text-muted-foreground",
      iconColor: "--muted-foreground",
    },
  },
} as const;
/** For another button that looks like one of these. */
export const pillLooks = looks.filled;

interface Option<Value> {
  readonly value: Value;
  readonly label: string;
  readonly icons?: Record<"icon" | "chosen", IconName>;
}

export const mediumOption = (value: Medium): Option<Medium> => ({
  value,
  label: libraryHeading(value),
  icons: mediumIcons[value],
});

/**
 * A few options on one line, of which one is chosen. They change what the screen shows. The line scrolls
 * to the edges of the screen, so it needs a parent that has the screen's gutter.
 */
export function ChoiceRow<Value extends string>({
  name,
  testID,
  look = "filled",
  value,
  options,
  scrolledRef,
  onChange,
}: {
  readonly name: string;
  readonly testID: string;
  readonly look?: keyof typeof looks;
  readonly value: Value | undefined;
  readonly options: ReadonlyArray<Option<Value>>;
  /** How far the row has scrolled, in dp. Kept by a part of the screen that stays when the row is drawn again. */
  readonly scrolledRef: RefObject<number>;
  readonly onChange: (value: Value) => void;
}) {
  const { rowClassName, className, chosen: chosenLook, other: otherLook } = looks[look];
  const rowRef = useRef<ScrollViewInstance>(null);
  const rowWidth = useRef(0);
  const places = useRef(new Map<Value, { readonly x: number; readonly width: number }>());

  /** Scrolls until all of an option is in view, or its start if it is wider than the screen. */
  function reveal(option: Value | undefined) {
    const place = option && places.current.get(option);
    if (!place || rowWidth.current === 0) return;
    // The gutter also shows some of the next option.
    const first = place.x + place.width + spacing.gutter - rowWidth.current;
    const last = Math.max(0, place.x - spacing.gutter);
    const x = Math.min(Math.max(scrolledRef.current, first), last);
    scrolledRef.current = x;
    rowRef.current?.scrollTo({ x, animated: false });
  }
  // A row that is drawn again would start at its beginning.
  useLayoutEffect(() => {
    rowRef.current?.scrollTo({ x: scrolledRef.current, animated: false });
  }, [scrolledRef]);
  const revealChosen = useEffectEvent(reveal);
  // The screen stays while another one is above it, so going back doesn't draw the row again.
  const isFocused = useIsFocused();
  useEffect(() => {
    if (isFocused) revealChosen(value);
  }, [isFocused, value]);
  return (
    <View accessibilityRole="tablist" accessibilityLabel={name} className="-mx-gutter">
      <ScrollView
        ref={rowRef}
        testID={testID}
        horizontal
        showsHorizontalScrollIndicator={false}
        // In Search, a tap counts at once while the keyboard is open.
        keyboardShouldPersistTaps="handled"
        // It would grow over the line below when it shares its parent with something that wraps.
        className="grow-0"
        contentContainerClassName={rowClassName}
        onScroll={({ nativeEvent: { contentOffset } }) => {
          scrolledRef.current = contentOffset.x;
        }}
        onLayout={({ nativeEvent: { layout } }) => {
          rowWidth.current = layout.width;
          reveal(value);
        }}
      >
        {options.map((option) => {
          const chosen = option.value === value;
          const colors = chosen ? chosenLook : otherLook;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="tab"
              accessibilityLabel={option.label}
              accessibilityState={{ selected: chosen }}
              className="min-h-12 min-w-12 justify-center active:opacity-80"
              onPress={() => {
                onChange(option.value);
                if (chosen) reveal(value);
              }}
              onLayout={({ nativeEvent: { layout } }) => {
                places.current.set(option.value, layout);
                if (chosen) reveal(value);
              }}
            >
              <View
                className={`flex-row items-center justify-center gap-2 ${className} ${colors.className}`}
              >
                {option.icons && (
                  <Icon
                    name={chosen ? option.icons.chosen : option.icons.icon}
                    color={colors.iconColor}
                    size={20}
                  />
                )}
                <Text className={`text-body ${colors.textClassName}`}>{option.label}</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
