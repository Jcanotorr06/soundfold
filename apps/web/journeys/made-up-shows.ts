const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = Date.now();
/** When its server says that a Show changed last. */
const CHANGED = Date.UTC(2025, 0, 1);

export const showLibraries = ["shows", "more-shows"];

/** The day before, at noon, so that it is yesterday whatever the time is. */
const yesterday = new Date(now - DAY).setHours(12, 0, 0, 0);

const episode = (id: string, title: string, publishedAt: number | null, duration = 3600) => ({
  id,
  title,
  publishedAt,
  addedAt: CHANGED,
  duration,
  audioFile: { metadata: { filename: `${id}.mp3` } },
});

const show = (
  id: string,
  libraryId: string,
  { title, author }: { readonly title: string; readonly author: string },
  episodes: ReadonlyArray<ReturnType<typeof episode>>,
) => ({
  id,
  libraryId,
  addedAt: CHANGED,
  updatedAt: CHANGED,
  media: {
    coverPath: "/cover.jpg",
    numEpisodes: episodes.length,
    metadata: { title, titleIgnorePrefix: title.replace(/^The (.*)$/u, "$1, The"), author },
    episodes,
  },
});

export const showDetails = [
  show("signal", "shows", { title: "The Signal", author: "Ana Núñez" }, [
    episode("pilot", "Pilot", Date.UTC(2019, 2, 12, 12)),
    episode("tenth", "Episode 10", yesterday),
    episode("undated", "Bonus", null),
    episode("begun", "Episode 9", now - 5 * DAY),
    episode("finished", "Episode 8", now - 10 * DAY),
  ]),
  show("tide", "more-shows", { title: "Low Tide", author: "Ben Ode" }, [
    episode("slack", "Slack Water", now - 3 * DAY),
    episode("dismissed", "Spring Tide", now - 40 * DAY),
  ]),
  show(
    "long",
    "more-shows",
    { title: "Every Day", author: "Cleo Wren" },
    Array.from({ length: 600 }, (_, index) =>
      episode(`day-${index + 1}`, `Day ${index + 1}`, Date.UTC(2020, 0, index + 1, 12)),
    ),
  ),
];

const heard = (
  libraryItemId: string,
  episodeId: string,
  currentTime: number,
  day: number,
  more: object = {},
) => ({
  libraryItemId,
  episodeId,
  currentTime,
  isFinished: false,
  hideFromContinueListening: false,
  lastUpdate: CHANGED + day * DAY,
  ...more,
});
export const heardEpisodes = [
  heard("signal", "begun", 900, 1),
  heard("signal", "finished", 3600, 2, { isFinished: true }),
  heard("tide", "slack", 1800, 3),
  heard("tide", "dismissed", 60, 4, { hideFromContinueListening: true }),
];

/** A Show that a journey can play, with Episodes of two minutes. One was begun on another device. */
export const playedShow = show("harbour", "shows", { title: "The Harbour", author: "Dora Lind" }, [
  episode("fog", "Fog Signal", now - 2 * DAY, 120),
  episode("ferry", "Ferry Bell", now - 4 * DAY, 120),
]);
export const heardOfPlayedShow = heard("harbour", "fog", 65, 5);

/** As somebody who means harm could write them. */
export const episodeNotes = `
  <style>body { display: none }</style>
  <p style="position: fixed; width: 9000px">Ana meets <b>Ben</b>.<script>document.title = "Broken into"</script>
  See <a href="https://example.com/tides" onclick="document.title = 'Broken into'">the tides</a> and
  <a href="javascript:document.title = 'Broken into'">this</a>.</p>
  <img src="x" onerror="document.title = 'Broken into'">
  <ol><li>High water<ul><li>In the morning</li></ul></li><li>Low water</li></ol>
  <p>${"Loooooong".repeat(60)}</p>
  </div></main></body>`;
