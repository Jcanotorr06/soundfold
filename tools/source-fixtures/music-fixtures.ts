// Some have no year or no genre, because servers often lack them.
export const albums = [
  {
    title: "The Échoes 2",
    year: "1998",
    genres: ["Folk", "R&B"],
    format: "flac",
    codec: "flac",
    replayGain: true,
  },
  {
    title: "The Échoes 10",
    year: "2004",
    genres: ["Folk"],
    format: "mp3",
    codec: "libmp3lame",
    replayGain: false,
  },
  { title: "La Brújula 2", year: "2011", format: "opus", codec: "libopus", replayGain: true },
  { title: "La Brújula 10", year: "2004", format: "m4a", codec: "aac", replayGain: false },
  { title: "A Méridian", format: "m4a", codec: "alac", replayGain: false },
];

export const albumTracks = [1, 2];

export const trackCounts = { small: albums.length * albumTracks.length, large: 50_000 };
