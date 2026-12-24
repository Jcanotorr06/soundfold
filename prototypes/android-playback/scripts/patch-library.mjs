// PROTOTYPE. Applies Soundfold's four changes to react-native-audio-browser 1.1.0. `npm run patch`
// then saves them as patches/*.patch, whose size is part of the answer.
import { readFileSync, writeFileSync } from 'node:fs'
const D = 'node_modules/react-native-audio-browser/android/src/main/java/com/audiobrowser/player/'
const edit = (file, pairs) => {
  let s = readFileSync(D + file, 'utf8')
  for (const [a, b] of pairs) {
    if (s.includes(b)) continue
    if (s.split(a).length !== 2) throw new Error(`${file}: expected one match for ${a}`)
    s = s.replace(a, () => b)
  }
  writeFileSync(D + file, s)
}
// 1 + 2. ReplayGain, and (measurement only) recording what reaches the speaker.
edit('PlayerEngineFactory.kt', [[
  'val renderer = DefaultRenderersFactory(context)\n', 'val renderer = SoundfoldRenderersFactory(context)\n'],
  ['  return PlayerEngine(loadControl, mediaFactory, exoPlayer)',
   '  exoPlayer.addAnalyticsListener(SoundfoldAudioLog)\n  return PlayerEngine(loadControl, mediaFactory, exoPlayer)']])
// 3. A Book as one timeline.
edit('MediaFactory.kt', [[
  '    val track = TrackFactory.fromMedia3(mediaItem)\n    val transformingFactory',
  '    val track = TrackFactory.fromMedia3(mediaItem)\n    soundfoldBookSource(mediaItem, track, this)?.let { return it }\n    val transformingFactory']])
// 4. Extra buttons.
edit('MediaSessionCommandManager.kt', [
  ['  private var currentFavorited: Boolean? = null\n',
   '  private var currentFavorited: Boolean? = null\n  private var extraButtons: List<CommandButton> = emptyList()\n'],
  ['  /** Call when the current track changes or its favorite state is toggled. */',
   `  /** Soundfold: replaces the buttons shown after the library's own. */
  fun updateExtraButtons(mediaSession: MediaSession, buttons: List<CommandButton>) {
    if (buttons.map { it.displayName to it.icon } == extraButtons.map { it.displayName to it.icon })
      return
    extraButtons = buttons
    sessionCommands = buildSessionCommands(currentCapabilities, currentSearchAvailable)
    buttonPreferences =
      buildButtonPreferences(
        deriveButtonSlots(currentCapabilities, currentRemoteButtonLayout),
        currentFavorited,
      )
    publishAvailableCommands(mediaSession)
    publishButtonPreferences(mediaSession)
  }

  /** Call when the current track changes or its favorite state is toggled. */`],
  ['    return sessionCommandsBuilder.build()\n',
   '    extraButtons.forEach { b -> b.sessionCommand?.let { sessionCommandsBuilder.add(it) } }\n\n    return sessionCommandsBuilder.build()\n'],
  ['        buttonFor(button, favorited).setSlots(*media3SlotsFor(slot)).build()\n      }\n',
   '        buttonFor(button, favorited).setSlots(*media3SlotsFor(slot)).build()\n      } + extraButtons\n'],
  ['      else -> {\n        Timber.Forest.w("Received unexpected',
   '      in extraButtons.map { it.sessionCommand?.customAction } ->\n        emitSoundfoldButton(player.context, command.customAction)\n      else -> {\n        Timber.Forest.w("Received unexpected'],
])
edit('Player.kt', [[
  '    mediaSessionCallback.commandManager.updateFavoriteState(mediaSession, favorited)\n',
  '    mediaSessionCallback.commandManager.updateFavoriteState(mediaSession, favorited)\n    mediaSessionCallback.commandManager.updateExtraButtons(mediaSession, soundfoldButtons(currentTrack))\n']])
writeFileSync(D + 'Soundfold.kt', readFileSync('native/Soundfold.kt', 'utf8'))
