import { expect, it } from "vite-plus/test";

import { applyUpNextEdit, moveUpNext, orderUpNext } from "./up-next-order.ts";

const episode = (id: string, libraryId = "shows") => ({ id, showId: libraryId, libraryId });

it("inserts newly queued Episodes without moving existing Episodes across libraries", () => {
  const first = episode("first");
  const second = episode("second");
  const other = episode("other", "more-shows");
  const added = episode("added");
  expect(orderUpNext([added, first, second, other], [first, other, second])).toEqual([
    added,
    first,
    other,
    second,
  ]);
});

it("keeps the surviving neighbor of a pending move when its first anchor is removed", () => {
  const first = episode("first");
  const second = episode("second");
  const third = episode("third");
  const moved = episode("moved");
  const edit = moveUpNext([first, second, third, moved], 3, 1);
  expect(edit).toBeDefined();
  if (edit) expect(applyUpNextEdit([first, third, moved], edit)).toEqual([first, moved, third]);
});
