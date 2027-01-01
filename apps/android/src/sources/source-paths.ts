/** Each server's own screen in Settings, and the form that signs in to it. */
export const sourcePaths = {
  music: { page: "/settings/navidrome", signIn: "/settings/navidrome-sign-in" },
  "books-and-shows": {
    page: "/settings/audiobookshelf",
    signIn: "/settings/audiobookshelf-sign-in",
  },
} as const;
