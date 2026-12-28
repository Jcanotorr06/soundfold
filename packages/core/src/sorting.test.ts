import { expect, it } from "@effect/vitest";

import { sortAlbums, sortByName } from "./sorting.ts";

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
