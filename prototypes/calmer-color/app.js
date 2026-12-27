// PROTOTYPE. State, the screens, the five bar shapes, and the options panel. Nothing is kept.
const D = DESIGN,
  $ = (q, r = document) => r.querySelector(q);
const NOW = { bars: "now", font: "wide", bg: "navy", color: "all", wash: "fade" },
  PICK = { bars: "card", font: "commissioner", bg: "graphite", color: "player", wash: "fade" };
const S = {
  ...PICK,
  theme: matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark",
  view: "phone",
  screen: "library",
  lib: "album",
  item: null,
  player: false,
  medium: "album",
  parked: 1,
  text: 1,
  note: false,
  playing: true,
  sort: 0,
  last: null,
};
const place = {
  album: { id: "halogen", n: 2, pos: 74 },
  book: { id: "moby", n: 42, pos: 512 },
  episode: { id: "baker", n: 0, pos: 1104 },
};
const BARS = [
  ["card", "Card", "The player floats, the navigation stays attached"],
  ["slim", "Attached", "Both attached to the edge, one row each"],
  ["float", "Both float", "The page shows around and below them"],
  [
    "row",
    "One row",
    "Player and icons share a row. Little room for the title, none with Parked covers",
  ],
  ["now", "Today", "As the app is now"],
];
const FONTS = {
  mona: ["Mona Sans, normal", "Mona Sans Variable"],
  instrument: ["Instrument Sans", "Instrument Sans Variable"],
  hanken: ["Hanken Grotesk", "Hanken Grotesk Variable"],
  figtree: ["Figtree", "Figtree Variable"],
  commissioner: ["Commissioner", "Commissioner Variable"],
  wide: ["Mona Sans, wide (today)", "Mona Sans Variable"],
};
// The base palette's teal, blue and red stay. Only the greys change.
const BG = {
  navy: { light: {}, dark: {} },
  graphite: {
    light: {
      background: "#f3f4f5",
      foreground: "#16181b",
      mutedForeground: "#53585e",
      secondary: "#e2e4e7",
      border: "#c9ccd0",
      input: "#767c83",
    },
    dark: {
      background: "#16181b",
      foreground: "#f1f2f3",
      mutedForeground: "#adb2b8",
      card: "#23262a",
      primaryForeground: "#16181b",
      secondary: "#2d3136",
      border: "#3c4147",
      input: "#7d848c",
    },
  },
  plain: {
    light: {
      background: "#ffffff",
      foreground: "#141414",
      mutedForeground: "#575757",
      card: "#f4f4f4",
      secondary: "#ececec",
      border: "#d4d4d4",
      input: "#7a7a7a",
    },
    dark: {
      background: "#0c0c0c",
      foreground: "#f4f4f4",
      mutedForeground: "#adadad",
      card: "#1d1d1d",
      primaryForeground: "#0c0c0c",
      secondary: "#282828",
      border: "#383838",
      input: "#808080",
    },
  },
};
const base = () => ({ ...D.basePalette[S.theme], ...BG[S.bg][S.theme] });
const css = (p) =>
  Object.entries(D.colorVariables(p))
    .map(([k, v]) => `${k}:${v}`)
    .join(";");
const LIT = {},
  RATIO = {};
function read(id, img) {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const x = c.getContext("2d");
  x.drawImage(img, 0, 0, 32, 32);
  const l = D.lightFromCover({ width: 32, height: 32, data: x.getImageData(0, 0, 32, 32).data });
  for (const t of ["light", "dark"]) {
    l[t].img = D.pngAddress(l[t].backdrop);
    l[t].gl = D.pngAddress(l[t].glow);
  }
  LIT[id] = l;
  RATIO[id] = img.naturalWidth / img.naturalHeight;
}
const lit = (id) => LIT[art(id)][S.theme];
/** The cover's main hue at a lightness that the neutral text can still be read on, or nothing for a grey cover. */
function wash(id) {
  const [, a, b] = D.toOklab(
    [1, 3, 5].map((i) => parseInt(lit(id).colors.primary.slice(i, i + 2), 16)),
  );
  const c = Math.hypot(a, b);
  if (c < 0.025) return;
  return D.toHex(
    D.toRgb({
      lightness: S.theme === "dark" ? 0.36 : 0.86,
      chroma: S.theme === "dark" ? 0.105 : 0.085,
      hue: Math.atan2(b, a),
    }),
  );
}

const cur = () => (S.medium === "none" ? null : place[S.medium]),
  it = () => cur() && LIB[cur().id];
const parkedIds = () =>
  ["album", "book", "episode"].filter((m) => m !== S.medium).slice(0, S.parked);
const len = () => {
  const p = cur(),
    i = it();
  return i.k === "album" ? TR[p.id][p.n - 1][1] : i.k === "book" ? 1660 : i.len;
};
const mm = (s) => {
  s = Math.floor(s);
  const h = Math.floor(s / 3600),
    m = Math.floor(s / 60) % 60,
    q = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${q}` : `${m}:${q}`;
};
const names = (m) => {
  const p = place[m],
    i = LIB[p.id];
  return i.k === "album"
    ? [TR[p.id][p.n - 1][0], i.by]
    : i.k === "book"
      ? [i.t, `Chapter ${p.n}`]
      : [i.t, i.by];
};
const ic = (n) =>
  `<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${ICONS[n]}</svg>`;
const cov = (id, x = "") =>
  `<img class="cover" src="${ART[art(id)]}" alt="" style="aspect-ratio:${RATIO[art(id)]};${x}">`;
const sq = (id) => {
  const r = RATIO[art(id)];
  return `<span class="sq">${cov(id, r < 1 ? "height:100%;width:auto" : "width:100%;height:auto")}</span>`;
};
const line = (k, p, big) => {
  const n = 40,
    seg =
      k === "book"
        ? "M0 20" + "a18 14 0 0 1 36 0".repeat(n)
        : k === "episode"
          ? "M0 14" + "q20 -14 40 0t40 0".repeat(n)
          : "M0 12q10 -9 20 0" + "t20 0".repeat(n * 2),
    s = `<svg width="1700" height="24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="${seg}"/></svg>`;
  return big
    ? `<div class="pl big-pl"><div>${s}<i data-w style="width:${p * 100}%">${s}</i></div><u data-x style="left:${p * 100}%"></u></div>`
    : `<div class="pl">${s}<i style="width:${p * 100}%">${s}</i></div>`;
};
const frac = (m) =>
  m === S.medium ? cur().pos / len() : { album: 0.4, book: 0.31, episode: 0.39 }[m];
const skipIc = () =>
  S.medium === "album"
    ? ["skip-back-fill", "skip-forward-fill", "Previous", "Next"]
    : ["clock-counter-clockwise", "clock-clockwise", "Back 30 seconds", "Forward 30 seconds"];
const playB = () =>
  `<button class="play" data-toggle aria-label="${S.playing ? "Pause" : "Play"}"><span>${ic(S.playing ? "pause-fill" : "play-fill")}</span></button>`;
const skipB = (n) =>
  `<button class="ib" data-skip="${n}" aria-label="${skipIc()[n > 0 ? 3 : 2]}">${ic(skipIc()[n > 0 ? 1 : 0])}</button>`;

/* The bars */
const back = (d) =>
  S.color === "all" && S.bars === "now"
    ? ""
    : `<div class="lit${d ? " drift" : ""}"><img src="${lit(cur().id).img}" alt=""></div>`;
const litCss = () => (S.bars === "now" && S.color !== "all" ? "" : css(lit(cur().id).colors));
const parkedB = () => {
  const p = parkedIds();
  return p.length
    ? `<div class="parked">${p.map((m) => `<button data-resume="${m}" aria-label="Resume ${LIB[place[m].id].t}">${sq(place[m].id)}</button>`).join("")}</div>`
    : "";
};
const hair = () => `<div class="hair"><i data-w style="width:${frac(S.medium) * 100}%"></i></div>`;
const who = () => {
  const [a, b] = names(S.medium);
  return `<button class="c" data-open aria-label="Open the player">${sq(cur().id)}</button><button class="tx" data-open tabindex="-1"><span class="t5 b">${a}</span><span class="t5 mu">${b}</span></button>`;
};
const NAV = [
  ["home", "house", "Home"],
  ["library", "stack", "Library"],
  ["search", "magnifying-glass", "Search"],
];
const nav = (icons, labels) =>
  `<div class="nav" role="tablist">${NAV.map(([s, i, l]) => {
    const on = S.screen === s;
    return `<button data-go="${s}" ${on ? 'aria-current="page"' : ""} aria-label="${l}">${icons ? ic(i + (on ? "-fill" : "")) : ""}${labels ? `<span class="${icons ? "t5" : "t4"}">${l}</span>` : ""}</button>`;
  }).join("")}</div>`;
const note = () =>
  S.note
    ? `<div class="note"><span class="g t4">Your Queue was replaced.</span><button class="lk t4" data-hush>Undo</button><button class="ib" data-hush aria-label="Dismiss">${ic("x")}</button></div>`
    : "";
function mini(k) {
  if (!cur()) return "";
  const two = parkedIds().length === 2;
  if (k === "now")
    return `<div class="mini"><div class="top1">${who()}<div class="ctl">${skipB(-1)}${playB()}${skipB(1)}</div></div>${line(it().k, frac(S.medium), 1).replace('class="pl big-pl"', 'class="pl big-pl" style="height:48px;padding-top:0"').replaceAll('class="lit"', "")}</div>`;
  if (k === "row")
    return `<div class="mini one" style="${litCss()}">${back()}${parkedIds().length ? who().replace(/<button class="tx".*<\/button>$/s, "") : who()}${playB()}${parkedB()}${hair()}</div>`;
  return `<div class="mini one" style="${litCss()}">${back()}${who()}${playB()}${two ? "" : skipB(1)}${parkedB()}${hair()}</div>`;
}
function bars() {
  if (S.view === "wide") {
    if (!cur()) return `<div class="bars k-wide">${note()}</div>`;
    const [a, b] = names(S.medium);
    return `<div class="bars k-wide">${note()}<div class="mini" style="${S.color === "all" ? "" : litCss()}">${S.color === "all" ? "" : back()}<div class="who"><button class="c" data-open aria-label="Open the player">${sq(cur().id)}</button><button class="tx" data-open><span class="t5 b">${a}</span><span class="t5 mu">${b}</span></button></div><div class="ctl">${skipB(-1)}${playB()}${skipB(1)}</div>${line(it().k, frac(S.medium), 1)}<div class="ctl">${parkedB()}<button class="ib" aria-label="Queue">${ic("queue")}</button></div><div class="vol">${ic("speaker-high").replace("<svg", '<svg width="22"')}<i></i></div></div></div>`;
  }
  const k = S.bars;
  return `<div class="bars k-${k} ${cur() ? "" : "none"}">${note()}${k === "row" ? `<div class="both">${mini(k)}${nav(1, 0)}</div>` : mini(k) + nav(k !== "now", 1)}</div>`;
}

/* The screens */
const tile = (id) =>
  `<button data-item="${id}">${cov(id)}<div class="tx"><div class="t4">${LIB[id].t}</div><div class="t5 mu">${LIB[id].by}</div></div></button>`;
const V = {
  home() {
    const ms = [...(cur() ? [S.medium] : []), ...parkedIds()];
    const one = (m, big) => {
      const [a, b] = names(m);
      return `<button class="line ${big ? "big" : ""}" data-resume="${m}">${sq(place[m].id)}<span class="g"><span class="${big ? "t2" : "t3"}" style="display:block">${a}</span><span class="t4 mu">${b}</span>${line(LIB[place[m].id].k, frac(m))}</span></button>`;
    };
    return `<div class="pad top"><h1 class="t1">Home</h1><div class="lines" data-lines style="margin-top:28px">${ms.map((m, i) => one(m, !i)).join("") || '<p class="t3 mu">Nothing has been played yet.</p>'}</div></div>${[
      ["Pick up again", ["middle", "light", "frank", "fruit"]],
      ["New Episodes", EPS],
      ["Just added", ["garden", "north", "signal", "time", "sea"]],
    ]
      .map(
        ([h, l]) =>
          `<h2 class="t2 pad" style="margin:36px 0 16px">${h}</h2><div class="row">${l.map(tile).join("")}</div>`,
      )
      .join("")}`;
  },
  library() {
    const l = { album: ALBUMS, book: BOOKS, show: SHOWS }[S.lib];
    return `<div class="pad top"><h1 class="t1">Library</h1><div class="tabs t3" style="margin-top:20px">${[
      ["album", "Music"],
      ["book", "Books"],
      ["show", "Shows"],
    ]
      .map(([k, n]) => `<button data-lib="${k}" aria-pressed="${S.lib === k}">${n}</button>`)
      .join(
        "",
      )}</div><h2 class="t2" style="margin:24px 0 16px">${{ album: "Albums", book: "All Books", show: "Shows" }[S.lib]}</h2><div class="chips t4" style="margin-bottom:24px">${["Name", "Year", "Recently added"].map((n, i) => `<button class="chip" data-sort="${i}" aria-pressed="${S.sort === i}">${n}</button>`).join("")}</div><div class="grid">${l.map(tile).join("")}</div></div>`;
  },
  search() {
    return `<div class="pad top"><h1 class="t1">Search</h1><div class="t4" style="margin:24px 0;border:1px solid var(--input);border-radius:99px;min-height:48px;display:flex;align-items:center;gap:12px;padding-inline:18px"><span style="width:20px">${ic("magnifying-glass")}</span>th</div>${[
      ["hound", "Book"],
      ["signal", "Album"],
      ["light", "Episode"],
      ["sea", "Album"],
      ["time", "Book"],
      ["north", "Album"],
      ["garden", "Book"],
      ["fern", "Album"],
      ["bridge", "Album"],
      ["soil", "Show"],
    ]
      .map(
        ([id, k]) =>
          `<button class="li" data-item="${id}">${sq(id)}<span class="g"><span class="t4" style="display:block">${LIB[id].t}</span><span class="t5 mu">${k} · ${LIB[id].by}</span></span></button>`,
      )
      .join("")}</div>`;
  },
  item() {
    const id = S.item,
      i = LIB[id],
      p = cur(),
      w = S.color === "all" ? null : wash(id),
      r = lit(id).colors,
      mine = w ? `--primary:${r.primary};--primary-foreground:${r.primaryForeground}` : "";
    const list =
      i.k === "album"
        ? TR[id].map(([t, n], x) => [
            x + 1,
            t,
            mm(n),
            `${id}:${x + 1}`,
            p?.id === id && p.n === x + 1,
          ])
        : i.k === "book"
          ? CH.map((t, x) => {
              const n = id === "moby" ? 40 + x : x + 1;
              return [
                n,
                id === "moby" ? t : n === i.ch ? i.ct : "Chapter " + n,
                mm(980 + x * 137),
                `${id}:${n}`,
                p?.id === id && p.n === n,
              ];
            })
          : i.k === "show"
            ? i.eps.map((e) => ["", LIB[e].t, LIB[e].d, `${e}:0`, p?.id === e])
            : [];
    const facts =
      i.k === "album"
        ? `${i.y} · ${TR[id].length} Tracks`
        : i.k === "book"
          ? `${i.h} · ${i.of} Chapters`
          : i.k === "show"
            ? `${i.eps.length} Episodes`
            : `${i.d} · ${mm(i.len)}`;
    const first = i.k === "show" ? i.eps[0] + ":0" : id + ":" + (i.k === "book" ? i.ch : 1);
    const bgc = S.wash === "flat" ? w : `linear-gradient(in oklab,${w},${w} 25%,var(--background))`;
    return `<div class="item" style="${S.wash === "flat" ? "min-height:100%" : ""}">${w && S.wash === "flat" ? `<div class="wash" style="height:100%;min-height:923px;background:${bgc}"></div>` : ""}<div class="item pad" style="padding-top:${S.view === "wide" ? 72 : 20}px">${w && S.wash === "fade" ? `<div class="wash" style="height:calc(100% + 40px);background:${bgc}"></div>` : ""}<button class="ib" data-back aria-label="Back" style="margin-inline-start:-12px">${ic("caret-left")}</button><div style="width:${RATIO[art(id)] < 1 ? 200 : 264}px;margin:12px 0 28px">${cov(id, "width:100%;height:auto")}</div><h1 class="t1">${i.t}</h1><p class="t3 mu" style="margin-top:12px">${i.by}</p><p class="t4 mu" style="margin-top:6px">${facts}</p><div style="display:flex;gap:8px;margin-top:20px;align-items:center"><button class="btn t4" data-play="${first}" style="${mine}">${ic("play-fill")}${i.k === "book" ? "Resume" : "Play"}</button>${i.k === "show" ? "" : `<button class="ib" aria-label="Favourite">${ic("heart")}</button>`}<button class="ib" aria-label="More">${ic("dots-three")}</button></div></div><div class="pad" style="padding-top:28px">${list.map(([n, t, d, pl, on]) => `<button class="li" data-play="${pl}">${n ? `<span class="n t4 mu">${n}</span>` : ""}<span class="g t4 ${on ? "b" : ""}">${t}</span><span class="t5 mu">${d}</span></button>`).join("") || '<p class="t4">Notes for this Episode, as the Show wrote them.</p>'}</div></div>`;
  },
};
const BTN = {
  album: [
    ["heart", "Favourite"],
    ["timer", "Sleep timer"],
    ["text-align-left", "Lyrics"],
    ["queue", "Queue"],
  ],
  book: [
    ["gauge", "Speed"],
    ["timer", "Sleep timer"],
    ["bookmark-simple", "Bookmark"],
    ["list-bullets", "Chapters"],
  ],
  episode: [
    ["gauge", "Speed"],
    ["timer", "Sleep timer"],
    ["notepad", "Notes"],
    ["queue", "Up Next"],
  ],
};
function player(anim) {
  const id = cur().id,
    [a, b] = names(S.medium),
    f = frac(S.medium);
  return `<div class="player ${anim ? "in" : ""}" style="${css(lit(id).colors)}">${`<div class="lit drift"><img src="${lit(id).img}" alt=""></div>`}<div class="scroll" style="padding:0"><div class="in2"><div class="pt"><button class="ib" data-close aria-label="Close the player" style="margin-inline-start:-12px">${ic("caret-down")}</button><span class="g"></span>${parkedIds()
    .map(
      (m) =>
        `<button class="pk" data-resume="${m}" aria-label="Resume ${LIB[place[m].id].t}">${sq(place[m].id)}</button>`,
    )
    .join(
      "",
    )}<button class="ib" aria-label="More">${ic("dots-three")}</button></div><div class="art" style="${RATIO[art(id)] < 1 ? "" : ""}"><img class="glow" src="${lit(id).gl}" alt="">${cov(id)}</div><h1 class="t1" style="${a.length > 22 ? "font-size:calc(36px*var(--ts))" : ""}">${a}</h1><p class="t3 mu" style="margin-top:6px">${b}</p><div style="margin-top:14px">${line(it().k, f, 1)}</div><div class="times t5 mu"><span data-p>${mm(cur().pos)}</span><span>${mm(len())}</span></div><div class="pc">${skipB(-1)}${playB()}${skipB(1)}</div><div class="pb">${BTN[S.medium].map(([i, l]) => `<button class="ib" aria-label="${l}">${ic(i)}</button>`).join("")}</div></div></div></div>`;
}

/* Drawing */
let shown = "";
function render(anim) {
  const f = $("#frame"),
    key = S.screen + S.lib + S.item + S.view,
    old = $(".scroll", f)?.scrollTop || 0,
    F = FONTS[S.font];
  if (S.player && !cur()) S.player = false;
  f.className = `frame ${S.view} ${S.playing ? "on" : "off"} ${S.text > 1.3 ? "bigtext" : ""}`;
  const root = S.color === "all" && cur() ? lit(cur().id).colors : base();
  f.style.cssText = `${css(root)};--ts:${S.text};--text:"${F[1]}";--tw:${S.font === "wide" ? "125%" : "100%"};color-scheme:${S.theme}`;
  f.innerHTML = `${S.color === "all" && cur() ? `<div class="lit drift"><img src="${lit(cur().id).img}" alt=""></div>` : ""}${S.view === "wide" ? `<div class="head t4">${[...NAV, ["settings", "", "Settings"]].map(([s, , l]) => `<button data-go="${s}" ${S.screen === s ? 'aria-current="page"' : ""}>${l}</button>`).join("")}</div>` : ""}<div class="scroll">${S.item ? V.item() : V[S.screen]()}</div>${bars()}${S.player ? player(anim) : ""}<div class="handle"></div>`;
  document.body.style.setProperty("--pagebg", root.background);
  if (key === shown) $(".scroll", f).scrollTop = old;
  shown = key;
  size();
  home();
  panel();
  $(".scroll", f).addEventListener("scroll", home, { passive: true });
}
/** On home, the player's bar appears once the three lines have scrolled away. */
function home() {
  const f = $("#frame"),
    m = $(".bars .mini", f);
  if (m && S.screen === "home" && !S.item && S.view === "phone")
    m.style.display =
      $("[data-lines]", f).getBoundingClientRect().bottom < f.getBoundingClientRect().top + 20
        ? ""
        : "none";
  measure();
}
function measure() {
  const f = $("#frame"),
    b = $(".bars", f);
  if (!b) return;
  const inset = parseFloat(getComputedStyle(f).getPropertyValue("--inset")),
    n = $(".note", b),
    all = b.offsetHeight - (n ? n.offsetHeight + 8 : 0);
  f.style.setProperty("--covered", b.offsetHeight + "px");
  const o = $("#cover-size");
  if (o)
    o.innerHTML =
      S.view === "wide"
        ? `<b>${all} px</b><p>of ${f.offsetHeight} covered at the bottom</p>`
        : `<b>${Math.round(all - inset)} dp</b><p>covered by the bars${inset ? `, plus ${inset} for Android's gesture area. Together ${Math.round((100 * all) / f.offsetHeight)}% of the screen` : `, ${Math.round((100 * all) / f.offsetHeight)}% of the screen`}</p>`;
}
const small = () => innerWidth <= 760;
function size() {
  const f = $("#frame");
  if (small()) return f.style.setProperty("--z", 1);
  const w = innerWidth - 340 - 40,
    h = innerHeight - 32,
    [a, b] = S.view === "wide" ? [1280, 800] : [412, 923];
  f.style.setProperty("--z", Math.min(w / a, h / b, 1.15));
}
function panel() {
  const g = (k, t, o) =>
      `<fieldset><legend>${t}</legend><div class="o">${o.map(([v, l]) => `<button data-set="${k}:${v}" aria-pressed="${String(S[k]) === String(v)}">${l}</button>`).join("")}</div></fieldset>`,
    same = (p) => Object.keys(p).every((k) => S[k] === p[k]),
    top = $("#panel").scrollTop;
  $("#panel").innerHTML =
    `<h1>Soundfold: calmer color</h1><div class="two"><button data-preset="pick" aria-pressed="${!same(NOW)}">New</button><button data-preset="now" aria-pressed="${same(NOW)}">Today</button></div><div class="size" id="cover-size"></div>
 ${g("bars", "Bottom bars", BARS)}<p>${BARS.find((b) => b[0] === S.bars)[2]}.</p>${g(
   "font",
   "Font for everything but headings",
   Object.entries(FONTS).map(([k, v]) => [k, v[0]]),
 )}${g("bg", "Neutral background", [
   ["graphite", "Graphite"],
   ["plain", "Plain"],
   ["navy", "Navy (today)"],
 ])}${g("theme", "Theme", [
   ["dark", "Dark"],
   ["light", "Light"],
 ])}${g("color", "Cover color", [
   ["player", "Player and item pages"],
   ["all", "Everywhere (today)"],
 ])}${g("wash", "Item page color", [
   ["fade", "Fades out"],
   ["flat", "Flat"],
 ])}
 ${g("screen", "Screen", [
   ["home", "Home"],
   ["library", "Library"],
   ["search", "Search"],
 ])}<div class="o"><button data-item="signal">Album</button><button data-item="fruit">Another</button><button data-item="hound">Book</button><button data-item="hours">Show</button><button data-open>Player</button></div>
 ${g("medium", "Playing", [
   ["album", "Track"],
   ["book", "Book"],
   ["episode", "Episode"],
   ["none", "Nothing"],
 ])}${g("parked", "Parked", [
   [0, "None"],
   [1, "One"],
   [2, "Two"],
 ])}${g("text", "Text size", [
   [1, "100%"],
   [1.5, "150%"],
   [2, "200%"],
 ])}${g("note", "Notice", [
   [false, "Hidden"],
   [true, "Shown"],
 ])}<div class="big-only">${g("view", "Shown on", [
   ["phone", "Phone"],
   ["wide", "Wide browser"],
 ])}</div><p class="big-only">Left and right arrow keys change the bars.</p>`;
  $("#panel").scrollTop = top;
  measure();
}
const go = (o, a) => {
  Object.assign(S, o);
  render(a);
};
document.addEventListener("click", (e) => {
  const h = (a) => e.target.closest(`[data-${a}]`),
    q = (a) => h(a)?.dataset[a];
  let v;
  if (e.target.id === "opts") {
    document.body.classList.toggle("open");
    e.target.textContent = document.body.classList.contains("open") ? "Done" : "Options";
    return;
  }
  if ((v = q("preset"))) {
    if (v === "now") {
      if (S.bars !== "now" || S.color !== "all")
        S.last = Object.fromEntries(Object.keys(PICK).map((k) => [k, S[k]]));
      return go(NOW);
    }
    return go(S.last || PICK);
  }
  if ((v = q("set"))) {
    let [k, x] = v.split(":");
    if (k === "parked" || k === "text") x = +x;
    if (k === "note") x = x === "true";
    if (k === "screen") ((S.item = null), (S.player = false));
    if (k === "view" && x === "wide") S.text = Math.min(S.text, 1.5);
    if (k === "medium" && x === "none") S.playing = false;
    S[k] = x;
    return render();
  }
  if (h("hush")) return go({ note: false });
  if (h("toggle")) return go({ playing: !S.playing });
  if ((v = q("skip"))) {
    const p = cur();
    if (S.medium === "album") {
      const n = TR[p.id].length;
      p.n = ((p.n - 1 + +v + n) % n) + 1;
      p.pos = 0;
    } else p.pos = Math.max(0, Math.min(len() - 1, p.pos + 30 * v));
    return render();
  }
  if ((v = q("resume"))) {
    if (v === S.medium) return go({ player: true }, 1);
    if (S.parked === 0) S.parked = 1;
    return go({ medium: v, playing: true });
  }
  if (h("open")) return cur() && go({ player: true }, !S.player);
  if (h("close")) return go({ player: false });
  if ((v = q("play"))) {
    const [id, n] = v.split(":"),
      k = LIB[id].k;
    place[k] = { id, n: +n, pos: 0 };
    return go({ medium: k, playing: true });
  }
  if ((v = q("item"))) return go({ item: v, player: false });
  if (h("back")) return go({ item: null });
  if ((v = q("lib"))) return go({ lib: v });
  if ((v = q("sort"))) return go({ sort: +v });
  if ((v = q("go"))) {
    if (v !== "settings") go({ screen: v, item: null });
  }
});
addEventListener("keydown", (e) => {
  const n = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!n) return;
  e.preventDefault();
  const i = BARS.findIndex((b) => b[0] === S.bars);
  go({ bars: BARS[(i + n + BARS.length) % BARS.length][0] });
});
addEventListener("resize", () => {
  if (small() && S.view === "wide") S.view = "phone";
  size();
  measure();
});
setInterval(() => {
  if (!S.playing || !cur()) return;
  const p = cur();
  p.pos = Math.min(len(), p.pos + 1);
  const f = frac(S.medium) * 100 + "%";
  document.querySelectorAll("[data-w]").forEach((x) => (x.style.width = f));
  document.querySelectorAll("[data-x]").forEach((x) => (x.style.left = f));
  document.querySelectorAll("[data-p]").forEach((x) => (x.textContent = mm(p.pos)));
}, 1000);
Promise.all(
  Object.entries(ART).map(
    ([id, u]) =>
      new Promise((r) => {
        const m = new Image();
        m.onload = () => {
          read(id, m);
          r();
        };
        m.src = u;
      }),
  ),
).then(() => render());
