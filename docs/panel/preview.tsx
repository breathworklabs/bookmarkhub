import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import {
  Archive,
  Bookmark,
  ChevronLeft,
  Clock,
  ExternalLink,
  Folder,
  FolderPlus,
  Inbox,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Settings,
  Sparkles,
  Star,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import './preview.css'

const designs = [
  [
    '0',
    'Obecny',
    320,
    80,
    'Pełne nazwy i szerokie wiersze. Dolna nawigacja zostawia mało miejsca na własne widoki.',
  ],
  [
    'A',
    'Lekki',
    264,
    64,
    'Spokojniejsze zaznaczenie, prostsze liczniki i mniej ramek. Wszystkie nazwy pozostają widoczne.',
  ],
  [
    'B',
    'Kompaktowy',
    232,
    56,
    'Skróty na dole zwalniają miejsce na widoki. Wymagają zapamiętania kilku ikon.',
  ],
  [
    'C',
    'Dwukolumnowy',
    280,
    60,
    'Stały pasek narzędzi po lewej oddziela ustawienia od biblioteki. Mniej miejsca na długie nazwy.',
  ],
] as const
type Row = [string, LucideIcon, number?]
const main: Row[] = [
  ['All Bookmarks', Bookmark, 1248],
  ['Starred', Star, 86],
  ['Recent', Clock, 32],
]
const system: Row[] = [
  ['Archived', Archive, 48],
  ['Trash', Trash2, 3],
  ['Uncategorized', Inbox, 92],
]
const folders = [
  'Design Systems',
  'React & TypeScript',
  'Inspirations',
  'AI & Automation',
  'Product research',
  'Motion design',
  'Open source',
  'Photography',
  'Reading list',
  'UI patterns',
  'Dev tools',
  'Creative coding',
  'Travel',
  'Writing',
  'Long-term project references',
  'Bookmarks to organize',
]
const utility: Row[] = [
  ['Shared', ExternalLink, 6],
  ['Trash', Trash2, 3],
]
const extras: Row[] = [
  ['Feedback', MessageSquare],
  ['Upcoming Features', Sparkles],
  ["What's New", ScrollText],
  ['Settings', Settings],
]
const counts = [24, 73, 45, 116, 29, 32, 58, 20, 42, 15, 8, 21, 78, 34, 25, 19]

function App() {
  const [short, setShort] = useState(false)
  const [long, setLong] = useState(false)
  const [fold, setFold] = useState(false)
  const [active, select] = useState('main0')
  const [screen, size] = useState(1280)
  const [hint, show] = useState('')
  function panel(index: number) {
    const [letter, name, expanded, collapsed, description] = designs[index]
    const width = fold ? collapsed : expanded
    const space = screen - width - 32
    const columns = Math.floor((space + 16) / 316)
    const rows = (list: Row[], group: string, icons = false) =>
      list.map(([label, Icon, count], i) => {
        const id = group + i
        const text = index && id === 'sys1' ? 'Deleted items' : label
        const iconOnly = icons || fold
        const title =
          label === 'Trash'
            ? id === 'sys1'
              ? 'Trash · widok'
              : 'Trash · strona kosza'
            : label
        const Glyph = !index && id === 'main0' ? Menu : Icon
        return (
          <button
            className={'row ' + (iconOnly ? 'icon ' : '') + id}
            key={id}
            aria-label={title}
            title={title}
            aria-pressed={active === id}
            onClick={() => {
              select(id)
              show(title)
            }}
          >
            <Glyph size={group === 'folder' ? 16 : 17} />
            {!iconOnly && (
              <>
                <span>{text}</span>
                {count !== undefined && (
                  <small>{count.toLocaleString('en-US')}</small>
                )}
                {id === 'extra2' && <i>New</i>}
              </>
            )}
          </button>
        )
      })
    const toggle = (
      <button
        className="toggle"
        title={fold ? 'Rozwiń wszystkie' : 'Zwiń wszystkie'}
        onClick={() => setFold(!fold)}
      >
        {fold ? (
          <PanelLeftOpen />
        ) : index === 0 ? (
          <>
            <ChevronLeft />
            Collapse
          </>
        ) : (
          <PanelLeftClose />
        )}
      </button>
    )
    const logo = (
      <div className="brand">
        <img src="/logo.png" alt="BookmarkHub" />
        {!fold && index !== 3 && <b>BookmarkHub</b>}
        {!fold && index !== 0 && index !== 3 && toggle}
      </div>
    )
    const tools = (
      <div className="extras">{rows(extras, 'extra', index >= 2)}</div>
    )
    return (
      <section key={letter} className={'variant v' + index}>
        <div className="label">
          <b>
            {letter} · {name}
          </b>
          <small>{width} px</small>
        </div>
        <div className="stage">
          <aside style={{ width }} aria-label={name}>
            {index === 3 && !fold && (
              <div className="rail">
                {logo}
                {tools}
                {toggle}
              </div>
            )}
            <div className="inner">
              {index === 3 && !fold ? (
                <div className="brand">
                  <b>BookmarkHub</b>
                </div>
              ) : (
                logo
              )}
              <div>{rows(main, 'main')}</div>
              {!fold && (
                <>
                  <div className="subtitle">
                    Views <FolderPlus size={16} />
                  </div>
                  <div className="scroll" tabIndex={0} aria-label="Views">
                    {rows(system, 'sys')}
                    <div className="folders">
                      {rows(
                        folders
                          .slice(0, long ? 16 : 3)
                          .map((title, i): Row => [title, Folder, counts[i]]),
                        'folder'
                      )}
                    </div>
                  </div>
                </>
              )}
              <div className="bottom">{rows(utility, 'other')}</div>
              {(index !== 3 || fold) && tools}
              {(index === 0 || fold) && toggle}
            </div>
          </aside>
        </div>
        <div className="meter">
          {Array.from({ length: columns }, (_, i) => (
            <span key={i} />
          ))}
        </div>
        <b className="measure">
          {columns} × {Math.floor((space - 16 * (columns - 1)) / columns)} px
        </b>
        <p>{description}</p>
      </section>
    )
  }
  return (
    <main className={(fold ? 'fold ' : '') + (short ? 'short' : '')}>
      <nav>
        <img src="/logo.png" alt="" />
        BookmarkHub <span>/</span> <a href="../karty/">Karty</a>
        <a href="/" target="_blank" rel="noreferrer">
          Otwórz aplikację ↗
        </a>
      </nav>
      <header>
        <div>
          <h1>Panel boczny</h1>
          <p>
            Porównaj układy. Kliknięcie pozycji zaznacza ją we wszystkich
            panelach.
          </p>
        </div>
        <div className="controls">
          <button aria-pressed={long} onClick={() => setLong(!long)}>
            Długa lista
          </button>
          <button aria-pressed={short} onClick={() => setShort(!short)}>
            Niski ekran
          </button>
          <button aria-pressed={fold} onClick={() => setFold(!fold)}>
            {fold ? 'Rozwiń' : 'Zwiń'} panele
          </button>
        </div>
      </header>
      <div className="guide">
        <div>
          <strong>Polecam A</strong> Pasuje do lekkich kart i oddaje bibliotece
          56 px. <span aria-live="polite">{hint && 'Wybrano · ' + hint}</span>
        </div>
        <label>
          Szerokość okna{' '}
          <select value={screen} onChange={(e) => size(Number(e.target.value))}>
            {[1024, 1200, 1280, 1440, 1536, 1600, 1920].map((w) => (
              <option value={w} key={w}>
                {w} px
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="panels">{designs.map((_, i) => panel(i))}</div>
      <p className="foot">
        Paski pod panelami pokazują liczbę i szerokość kart przy wybranej
        szerokości okna. Obliczenia uwzględniają marginesy 16 px i minimalną
        szerokość karty 300 px, bez paska przewijania. Makiety korzystają z
        przykładowych danych. W wariantach A–C „Deleted items” oznacza widok
        usuniętych wpisów, a „Trash” otwierałby stronę kosza.
      </p>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
