import { expect, it } from "@effect/vitest";

import { sortAgainByName, sortAlbums, sortByName } from "./sorting.ts";

const album = (title: string, more: object = {}) => ({
  id: title,
  title,
  artist: "",
  artistIds: [],
  ...more,
});
const titles = (
  order: Parameters<typeof sortAlbums>[1],
  ...albums: Array<ReturnType<typeof album>>
) => sortAlbums(sortByName(albums), order).map(({ title }) => title);

it("names ignore capitals and accents, and numbers go by value", () => {
  expect(
    titles(
      "name",
      album("Zebra"),
      album("Track 10"),
      album("éclair"),
      album("track 2"),
      album("Echo"),
    ),
  ).toEqual(["Echo", "éclair", "track 2", "Track 10", "Zebra"]);
  // These letters aren't an ordinary one with an accent, so Unicode doesn't take them apart.
  expect(titles("name", album("Oz"), album("Øy"), album("Straße"), album("Strasse 2"))).toEqual([
    "Øy",
    "Oz",
    "Straße",
    "Strasse 2",
  ]);
});

it("the server decides which leading words to ignore", () => {
  expect(
    titles(
      "name",
      album("La Bamba", { sortTitle: "bamba" }),
      album("The The", { sortTitle: "the the" }),
      album("Cat"),
    ),
  ).toEqual(["La Bamba", "Cat", "The The"]);
  // Without a name to sort by, only English articles are ignored, and never a whole name.
  expect(
    titles("name", album("The Dog"), album("La Bamba"), album("An Apple"), album("A")),
  ).toEqual(["A", "An Apple", "The Dog", "La Bamba"]);
});

it("the newest years come first, and albums without one last", () => {
  expect(
    titles(
      "year",
      album("None"),
      album("B", { year: 1998 }),
      album("New", { year: 2020 }),
      album("A", { year: 1998 }),
    ),
  ).toEqual(["New", "A", "B", "None"]);
});

it("the albums that the server got last come first", () => {
  expect(
    titles(
      "recently-added",
      album("Old", { addedAt: 1 }),
      album("None"),
      album("New", { addedAt: 3 }),
    ),
  ).toEqual(["New", "Old", "None"]);
});

it("albums with the same name keep one order, whatever order they arrive in", () => {
  const one = { ...album("Same"), id: "one" };
  const two = { ...album("same"), id: "two" };
  const three = { ...album("Same"), id: "three" };
  const ids = (...albums: Array<typeof one>) => sortByName(albums).map(({ id }) => id);
  expect(ids(one, two, three)).toEqual(ids(three, two, one));
});

it("adding to a list in order gives the same as sorting all of it", () => {
  const [zoo, ann, two, ten] = ["Zoo", "The Ann", "Moss 2", "Moss 10"].map((title) => album(title));
  const before = sortByName([zoo, ann, two, ten].flatMap((item) => item ?? []));
  const [bee, last, renamed] = [album("Bee"), album("Zz"), album("A Cat", { id: "Zoo" })];
  // Two are new, one was renamed, and one is gone.
  const now = [renamed, last, ...before.filter((item) => item !== zoo && item !== ten), bee];
  expect(sortAgainByName(before, now).map(({ title }) => title)).toEqual([
    "The Ann",
    "Bee",
    "A Cat",
    "Moss 2",
    "Zz",
  ]);
  expect(sortAgainByName([], now)).toEqual(sortByName(now));
  expect(sortAgainByName(before, [])).toEqual([]);
});
