/* Throwaway A/B prototype. Same 10,000 Tracks and interactions, two rendering stacks. */
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ScrollView, Text, View } from 'react-native-web'

const ROW_HEIGHT = 38
const HEADER_HEIGHT = 36
const OVERSCAN = 8
const DRAG_TYPE = 'application/x-soundfold-tracks'
const COLUMNS = [
  { key: 'title', label: 'Track', width: '39%' },
  { key: 'artist', label: 'Artist', width: '26%' },
  { key: 'album', label: 'Album', width: '25%' },
  { key: 'seconds', label: 'Time', width: '10%' },
]
const ARTISTS = ['Ash Harbour', 'The Glass Coast', 'Mira Vale', 'North Relay', 'Cedar Lines',
  'Signal Orchard', 'Fallow Year', 'Night Transit', 'Fern Static', 'Field Maps', 'Quiet Weather']
const FIRST = ['Amber', 'Quiet', 'Silver', 'Winter', 'Low', 'Paper', 'Early', 'Hidden', 'North', 'Open']
const SECOND = ['Water', 'Light', 'Fields', 'Roads', 'Skies', 'Waves', 'Signals', 'Air', 'Houses', 'Hills']
const TRACKS = Array.from({ length: 10_000 }, (_, index) => ({
  id: index,
  title: `${FIRST[index % 10]} ${SECOND[Math.floor(index / 10) % 10]} ${Math.floor(index / 100) + 1}`,
  artist: ARTISTS[(index * 7 + Math.floor(index / 41)) % ARTISTS.length],
  album: `${SECOND[(index * 3) % 10]} at ${FIRST[Math.floor(index / 19) % 10]}`,
  seconds: 94 + (index * 53) % 385,
}))
const collator = new Intl.Collator('en', { numeric: true })
const formatNumber = new Intl.NumberFormat('en')
const rowId = index => `track-row-${index}`

function displayValue(track, key) {
  if (key !== 'seconds') return track[key]
  return `${Math.floor(track.seconds / 60)}:${String(track.seconds % 60).padStart(2, '0')}`
}

function ColumnButton({ column, direction, sortBy }) {
  return (
    <button type="button" className="column-button" onClick={() => sortBy(column.key)}>
      {column.label}
      {direction && <span aria-hidden="true">{direction === 'ascending' ? '↑' : '↓'}</span>}
    </button>
  )
}

// The DOM is sufficient for setting draggable on a <tr>.
// View does not forward draggable, so RN Web needs a DOM ref.
function enableDrag(node) {
  if (node) node.draggable = true
}

function TracksTable({ variant, model, scrollNode, onScroll, gridNode }) {
  const {
    rows, first, last, active, selection, sort, sortBy, handleKeys, handleClick,
    handleContextMenu, handleDragStart,
  } = model
  const gridProps = {
    role: 'grid',
    tabIndex: 0,
    'aria-label': 'Music library',
    'aria-multiselectable': true,
    'aria-rowcount': rows.length + 1,
    'aria-activedescendant': active >= first && active < last ? rowId(active) : undefined,
    ref: gridNode,
  }
  const handlers = {
    onKeyDown: handleKeys,
    onClick: handleClick,
    onContextMenu: handleContextMenu,
    onDragStart: handleDragStart,
  }
  const rendered = rows.slice(first, last)
  const before = first * ROW_HEIGHT
  const after = (rows.length - last) * ROW_HEIGHT
  const header = COLUMNS.map(column => {
    const direction = sort.key === column.key ? sort.direction : undefined
    return { column, direction, button: <ColumnButton {...{ column, direction, sortBy }} /> }
  })

  if (variant === 'rnw') {
    return (
      <div {...handlers}>
        <div {...gridProps} className="grid">
          <ScrollView ref={scrollNode} onScroll={event => onScroll(event.nativeEvent.contentOffset.y)}
            style={{ height: 'var(--viewport)' }} scrollEventThrottle={16} stickyHeaderIndices={[0]}>
            <View role="row" aria-rowindex={1} style={nativeHeader}>
              {header.map(({ column, direction, button }) => (
                <View key={column.key} role="columnheader" aria-sort={direction}
                  style={{ width: column.width, height: HEADER_HEIGHT }}>{button}</View>
              ))}
            </View>
            <View aria-hidden style={{ height: before }} />
            {rendered.map((track, offset) => {
              const index = first + offset
              const selected = selection.has(track.id)
              return (
                <View key={track.id} id={rowId(index)} role="row" aria-rowindex={index + 2}
                  aria-selected={selected} dataSet={{ 'track-index': index, active: index === active }}
                  ref={enableDrag} style={nativeRow}>
                  {COLUMNS.map(column => (
                    <View key={column.key} role="gridcell" style={{ width: column.width, paddingHorizontal: 12 }}>
                      <Text numberOfLines={1} style={{ color: 'inherit', fontFamily: 'inherit', fontSize: 13 }}>
                        {displayValue(track, column.key)}
                      </Text>
                    </View>
                  ))}
                </View>
              )
            })}
            <View aria-hidden style={{ height: after }} />
          </ScrollView>
        </div>
      </div>
    )
  }

  return (
    <div className="dom-scroll" ref={scrollNode} onScroll={event => onScroll(event.currentTarget.scrollTop)}>
      <table {...gridProps} {...handlers} className="grid dom-table">
        <colgroup>
          {COLUMNS.map(column => <col key={column.key} style={{ width: column.width }} />)}
        </colgroup>
        <thead>
          <tr aria-rowindex={1}>
            {header.map(({ column, direction, button }) => (
              <th key={column.key} scope="col" aria-sort={direction}>{button}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {before > 0 && <tr aria-hidden="true"><td colSpan={4} style={{ height: before }} /></tr>}
          {rendered.map((track, offset) => {
            const index = first + offset
            return (
              <tr key={track.id} id={rowId(index)} data-track-index={index} data-active={index === active}
                aria-selected={selection.has(track.id)} aria-rowindex={index + 2} draggable>
                {COLUMNS.map(column => <td key={column.key}>{displayValue(track, column.key)}</td>)}
              </tr>
            )
          })}
          {after > 0 && <tr aria-hidden="true"><td colSpan={4} style={{ height: after }} /></tr>}
        </tbody>
      </table>
    </div>
  )
}

const nativeHeader = {
  height: HEADER_HEIGHT,
  flexDirection: 'row',
  backgroundColor: 'var(--panel-high)',
}
const nativeRow = {
  height: ROW_HEIGHT,
  flexDirection: 'row',
  justifyContent: 'flex-start',
  alignItems: 'center',
}

function App() {
  const [variant, setVariant] = useState(
    () => new URLSearchParams(location.search).get('variant') === 'rnw' ? 'rnw' : 'dom',
  )
  const [sort, setSort] = useState({ key: 'title', direction: 'ascending' })
  const [selection, setSelection] = useState(new Set())
  const [active, setActive] = useState(0)
  const [offset, setOffset] = useState(0)
  const [height, setHeight] = useState(320)
  const [menu, setMenu] = useState(null)
  const [playlist, setPlaylist] = useState(new Set())
  const [dragOver, setDragOver] = useState(false)
  const [message, setMessage] = useState('')
  const savedScroll = useRef(0)
  const scrollNode = useRef(null)
  const gridNode = useRef(null)
  const anchor = useRef(null)
  const playlistTarget = useRef(null)
  const rows = useMemo(() => [...TRACKS].sort((a, b) => {
    const diff = sort.key === 'seconds'
      ? a.seconds - b.seconds
      : collator.compare(a[sort.key], b[sort.key])
    return diff * (sort.direction === 'ascending' ? 1 : -1) || a.id - b.id
  }), [sort])

  const first = Math.max(0, Math.floor(offset / ROW_HEIGHT) - OVERSCAN)
  const last = Math.min(rows.length, Math.ceil((offset + height) / ROW_HEIGHT) + OVERSCAN)
  const selectedCount = selection.size

  function viewport() {
    return scrollNode.current?.getScrollableNode?.() ?? scrollNode.current
  }

  useLayoutEffect(() => {
    const node = viewport()
    node.dataset.viewport = ''
    node.scrollTop = savedScroll.current
    setOffset(node.scrollTop)
    const measure = () => setHeight(node.clientHeight)
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    measure()
    return () => observer.disconnect()
  }, [variant])

  function showVariant(next) {
    if (variant === next) return
    if (window.self === window.top) {
      const url = new URL(location.href)
      url.searchParams.set('variant', next)
      history.replaceState(null, '', url)
    }
    savedScroll.current = viewport().scrollTop
    setVariant(next)
    setMenu(null)
  }

  function sortBy(key) {
    setSort({ key, direction: sort.key === key && sort.direction === 'ascending' ? 'descending' : 'ascending' })
    setActive(0)
    anchor.current = null
    viewport().scrollTop = 0
    setOffset(0)
  }

  function select(index, { range = false, toggle = false } = {}) {
    const { id } = rows[index]
    if (range) {
      const start = anchor.current ?? active
      anchor.current = start
      const ids = rows.slice(Math.min(index, start), Math.max(index, start) + 1).map(track => track.id)
      setSelection(new Set(ids))
    } else {
      anchor.current = index
      if (toggle) {
        setSelection(previous => {
          const next = new Set(previous)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      } else {
        setSelection(new Set([id]))
      }
    }
    setActive(index)
  }

  function scrollToRow(index) {
    const node = viewport()
    const rowTop = index * ROW_HEIGHT
    const visibleHeight = node.clientHeight - HEADER_HEIGHT
    if (rowTop < node.scrollTop) node.scrollTop = rowTop
    else if (rowTop + ROW_HEIGHT > node.scrollTop + visibleHeight) {
      node.scrollTop = rowTop + ROW_HEIGHT - visibleHeight
    }
    setOffset(node.scrollTop)
  }

  function handleKeys(event) {
    if (event.target !== gridNode.current) return
    const page = Math.max(1, Math.floor((height - HEADER_HEIGHT) / ROW_HEIGHT) - 1)
    const navigation = {
      ArrowUp: active - 1, ArrowDown: active + 1, Home: 0, End: rows.length - 1,
      PageUp: active - page, PageDown: active + page,
    }
    if (Object.hasOwn(navigation, event.key)) {
      event.preventDefault()
      const index = Math.min(rows.length - 1, Math.max(0, navigation[event.key]))
      if (event.shiftKey) select(index, { range: true })
      else {
        anchor.current = index
        setActive(index)
      }
      scrollToRow(index)
    } else if (event.key === ' ' && !(event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      select(active, { range: event.shiftKey, toggle: true })
      scrollToRow(active)
    } else if (event.key.toLowerCase() === 'a' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      setSelection(new Set(rows.map(track => track.id)))
    } else if (event.key === 'Escape') {
      setSelection(new Set())
    } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      scrollToRow(active)
      const node = viewport()
      const bounds = node.getBoundingClientRect()
      openMenu(active, bounds.left + 18,
        bounds.top + HEADER_HEIGHT + (active + 1) * ROW_HEIGHT - node.scrollTop)
    }
  }

  function rowIndexAt(event) {
    const value = event.target.closest('[data-track-index]')?.dataset.trackIndex
    return value === undefined ? null : Number(value)
  }

  function focusGrid() {
    gridNode.current.focus({ preventScroll: true })
  }

  function handleClick(event) {
    const index = rowIndexAt(event)
    if (index === null) return
    select(index, { range: event.shiftKey, toggle: event.ctrlKey || event.metaKey })
    focusGrid()
  }

  function openMenu(index, x, y) {
    const track = rows[index]
    const ids = selection.has(track.id) ? [...selection] : [track.id]
    if (!selection.has(track.id)) select(index)
    setMenu({
      ids,
      x: Math.max(8, Math.min(x, window.innerWidth - 210)),
      y: Math.max(8, Math.min(y, window.innerHeight - 76)),
    })
  }

  function handleContextMenu(event) {
    const index = rowIndexAt(event)
    if (index === null) return
    event.preventDefault()
    openMenu(index, event.clientX, event.clientY)
  }

  function handleDragStart(event) {
    const index = rowIndexAt(event)
    if (index === null) return
    const id = rows[index].id
    const ids = selection.has(id) ? [...selection] : [id]
    event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(ids))
    event.dataTransfer.effectAllowed = 'copy'
  }

  function addToPlaylist(ids) {
    setPlaylist(previous => new Set([...previous, ...ids]))
    setMessage(`Playlist updated · ${formatNumber.format(ids.length)} ${ids.length === 1 ? 'Track' : 'Tracks'} submitted`)
  }

  function handleDrop(event) {
    event.preventDefault()
    setDragOver(false)
    const data = event.dataTransfer.getData(DRAG_TYPE)
    if (data) addToPlaylist(JSON.parse(data))
  }

  function closeMenu() {
    setMenu(null)
    focusGrid()
  }

  const model = {
    rows, first, last, active, selection, sort, sortBy,
    handleKeys, handleClick, handleContextMenu, handleDragStart,
  }
  return (
    <main>
      <header className="page-heading">
        <div>
          <p className="prototype-label">Soundfold prototype</p>
          <h1>Music library</h1>
          <p className="muted">10,000 synthetic Tracks</p>
        </div>
        <div className="switcher" aria-label="Table implementation" role="group">
          <button type="button" aria-pressed={variant === 'dom'} onClick={() => showVariant('dom')}>Plain DOM</button>
          <button type="button" aria-pressed={variant === 'rnw'} onClick={() => showVariant('rnw')}>React Native Web</button>
        </div>
      </header>
      <div className="workspace">
        <section className="library">
          <div className="table-toolbar">
            <span role="status">{formatNumber.format(selectedCount)} selected</span>
            <button type="button" disabled={!selectedCount} onClick={() => addToPlaylist(selection)}>
              Add selection to playlist
            </button>
          </div>
          <TracksTable key={variant} {...{ variant, model, scrollNode, onScroll: setOffset, gridNode }} />
          <footer className="table-footer">
            <span>{formatNumber.format(Math.floor(offset / ROW_HEIGHT) + 1)} of 10,000</span>
            <span>{last - first} rows mounted</span>
          </footer>
        </section>
        <aside className={`playlist${dragOver ? ' dropping' : ''}`} ref={playlistTarget}
          onDragOver={event => {
            if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'copy'
            setDragOver(true)
          }}
          onDragLeave={event => {
            if (!playlistTarget.current.contains(event.relatedTarget)) setDragOver(false)
          }}
          onDrop={handleDrop}>
          <h2>Road trip</h2>
          <p className="muted">{formatNumber.format(playlist.size)} {playlist.size === 1 ? 'Track' : 'Tracks'}</p>
          {playlist.size === 0 ? <p className="drop-hint">Drop Tracks here</p> : (
            <>
              <ul>{[...playlist].slice(-5).map(id => <li key={id}>{TRACKS[id].title}</li>)}</ul>
              <button type="button" onClick={() => { setPlaylist(new Set()); setMessage('Playlist cleared') }}>Clear</button>
            </>
          )}
          <p className="feedback" role="status">{message}</p>
        </aside>
      </div>
      <details>
        <summary>Keyboard and mouse controls</summary>
        <p>Click a column to sort. Ctrl or Cmd toggles a Track, and Shift selects a range.
          Right-click a Track or drag the selection onto Road trip.</p>
        <p>Tab to the grid. Arrow keys, Page Up, Page Down, Home and End move the active row.
          Use Space to select, Shift + arrows to extend, Ctrl or Cmd + A to select all and Shift + F10 for the menu.</p>
      </details>
      {menu && (
        <>
          <div className="menu-backdrop" onPointerDown={closeMenu} />
          <div className="context-menu" style={{ left: menu.x, top: menu.y }}
            onKeyDown={event => { if (event.key === 'Escape') closeMenu() }}>
            <button type="button" autoFocus onClick={() => { addToPlaylist(menu.ids); closeMenu() }}>
              Add {menu.ids.length === 1 ? 'Track' : `${formatNumber.format(menu.ids.length)} Tracks`} to playlist
            </button>
          </div>
        </>
      )}
    </main>
  )
}

createRoot(document.getElementById('root')).render(<App />)
