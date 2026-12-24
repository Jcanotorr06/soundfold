# Separate DOM and native rendering

Browser and Windows use one React DOM interface, with Windows-specific integrations in the desktop shell. Android phone and TV use one Expo project with separate build profiles. All clients use the same plain TypeScript behavior and design tokens. Each interface owns its components, navigation, hooks and platform adapters.

A universal Expo interface would share more components, but the browser and Windows need semantic HTML, keyboard navigation, context menus and drag and drop for features such as the Tracks table. TV needs screens designed around remote focus. Separate rendering lets each interface use its platform's controls, at the cost of maintaining more than one presentation. Shared behavior and same-PR parity keep changes consistent across those presentations.

The [client architecture and parity guide](../client-architecture.md) records the dependency boundaries and review rules.
