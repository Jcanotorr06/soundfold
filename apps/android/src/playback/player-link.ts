/**
 * Whether an address from outside the app is that of the player. The first one is what the library opens
 * the app with when the playback notification is tapped.
 */
export const isPlayerLink = (address: string) =>
  /^(?:audiobrowser:\/\/notification|soundfold:\/\/\/?player)(?:[/?#]|$)/u.test(address);
