# Large library table prototype

Compare a plain DOM table and a React Native Web table with the same 10,000 synthetic Tracks. This is a throwaway prototype for [Large library table in the browser](https://github.com/Jcanotorr06/soundfold/issues/23).

## Run

From this directory, with Node and npm installed:

```sh
npm ci --legacy-peer-deps && npm run build
```

Open `dist/index.html` in a browser. The HTML works offline. Use the switcher or open `?variant=dom` or `?variant=rnw`. The switcher keeps the scroll position, sorting, selection and playlist. The playlist lives in memory for the session.

## Compare

1. Scroll through the Tracks and drag the scrollbar thumb to the end. The footer shows the first visible row and how many rows are mounted.
2. Sort by Time twice. Click a Track, Ctrl or Cmd-click a second Track, then Shift-click a third to try a range. Check which Tracks stay selected after sorting.
3. Right-click a selected Track to add the selection to Road trip. Then select a different group and drag it onto the playlist.
4. Tab to the grid. Try End, Shift + Up, Shift + F10, and Escape. The keyboard controls are also listed below the table.

Both variants use the same fixed-height virtual window, sorting, selection and event handling. The DOM version renders a native table. The React Native Web version uses ScrollView, View and Text, with explicit row and cell roles. It uses a DOM ref to enable native dragging on a View. Keyboard shortcuts, the context menu and playlist drops use browser events in both versions.
