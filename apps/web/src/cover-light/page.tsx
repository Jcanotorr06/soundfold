import "../styles.css";
import { madeUpCover, madeUpCovers, pngAddress } from "@soundfold/design";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";

import { Button } from "#components/ui/button.tsx";

import { CoverLight } from "./cover-light.tsx";
import { Cover } from "./cover.tsx";

// A page lit by made-up covers, at /cover-light/ in development. The journeys check it, and it isn't
// part of the app. Add ?cover= and an address to try another cover.

const covers = new Map<string, string>(
  madeUpCovers.map((name) => [name, pngAddress(madeUpCover(name).png)]),
);
const added = new URLSearchParams(location.search).get("cover");
if (added !== null) covers.set("added", added);

const texts = { noCover: "none", playing: "drifting", link: "link" };

function CoverLightPage() {
  const [name, setName] = useState<string>("busy");
  const [playing, setPlaying] = useState(true);
  const cover = covers.get(name);
  return (
    <main className="flex min-h-screen flex-col gap-section py-section">
      <CoverLight
        cover={cover === undefined ? cover : { id: name, address: cover }}
        drifting={playing}
      />
      <section className="flex flex-wrap items-end gap-section px-gutter">
        {cover !== undefined && <Cover source={cover} name="" className="h-72" />}
        <div className="flex flex-col items-start gap-4">
          <h1 className="text-display">{name}</h1>
          <p className="text-title text-muted-foreground">{name}</p>
          <a href="/" className="text-body text-link underline">
            {texts.link}
          </a>
          <div className="flex flex-wrap gap-4">
            <Button aria-pressed={playing} onClick={() => setPlaying(!playing)}>
              {texts.playing}
            </Button>
            <Button variant="secondary" onClick={() => setName(texts.noCover)}>
              {texts.noCover}
            </Button>
          </div>
        </div>
      </section>
      <ul className="flex gap-covers overflow-x-auto px-gutter py-2">
        {[...covers].map(([other, source]) => (
          <li key={other} className="shrink-0">
            <button type="button" aria-pressed={other === name} onClick={() => setName(other)}>
              <Cover source={source} name={other} className="h-40" />
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("cover-light/index.html has no #root.");

createRoot(root).render(
  <StrictMode>
    <CoverLightPage />
  </StrictMode>,
);
