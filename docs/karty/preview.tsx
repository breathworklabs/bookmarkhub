import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import {
  Archive,
  ArrowUpRight,
  Columns3,
  ExternalLink,
  Heart,
  LayoutGrid,
  Menu,
  MessageCircle,
  Repeat2,
  Share2,
  Star,
  MoreHorizontal,
} from 'lucide-react'
import { SiReact, SiVercel } from 'react-icons/si'
import { mockBookmarks } from '../../src/data/mockBookmarks'
import './preview.css'

const designs = [
  [
    'Obecna',
    'Punkt odniesienia',
    'Osobne rzędy na statystyki, tagi i akcje zajmują sporo miejsca, zwłaszcza gdy tagi się zawijają.',
  ],
  [
    'Lekka',
    'Więcej miejsca na wpis',
    'Tagi bez tła i wspólny rząd statystyk oraz akcji skracają stopkę. Miniatura zostaje pod tekstem, więc kolejność czytania się nie zmienia.',
  ],
  [
    'Z okładką',
    'Najpierw obraz',
    'Miniatura zajmuje całą szerokość u góry. Łatwiej rozpoznać zapisany materiał po grafice, ale teksty w sąsiednich kartach zaczynają się na różnych wysokościach.',
  ],
  [
    'Zwarta',
    'Więcej wpisów na ekranie',
    'Mniejsza miniatura obok autora, węższe odstępy i tekst 15 px. Dobry wybór do szybkiego przeglądania, jeśli rzadko szukasz po grafice.',
  ],
]
const entries = mockBookmarks.slice(0, 3)
function Art({ item }: { item: number }) {
  if (item === 1) return null
  return (
    <div aria-hidden className={item === 0 ? 'art react' : 'art next'}>
      {item === 0 ? (
        <>
          <SiReact />
          <strong>React 19</strong>
        </>
      ) : (
        <>
          <SiVercel />
          <strong>Next.js 15</strong>
        </>
      )}
    </div>
  )
}
function Card({ variant, item }: { variant: number; item: number }) {
  const post = entries[item]
  const stats = (
    <div className="stats">
      <Heart />0<Repeat2 />0<MessageCircle />0
    </div>
  )
  const actions = (
    <div className="actions">
      <Star
        className={post.is_starred ? 'saved' : ''}
        fill={post.is_starred ? 'currentColor' : 'none'}
      />
      <Archive />
      <Share2 />
      <ExternalLink />
    </div>
  )
  return (
    <article className={'v' + variant} tabIndex={0}>
      {variant === 2 && <Art item={item} />}
      <header>
        <div className="avatar">{post.author?.[0]}</div>
        <div>
          <b>{post.author}</b> <small>DEMO</small>
          <div className="date">x.com · 12/14/2026</div>
        </div>
        {variant === 3 && <Art item={item} />}
        {variant === 0 ? (
          <Menu className="menu" />
        ) : (
          <MoreHorizontal className="menu" />
        )}
      </header>
      <div className="copy">{post.content}</div>
      {variant < 2 && <Art item={item} />}
      <footer>
        {variant === 0 && stats}
        <div className="tags">
          {post.tags?.map((tag) => (
            <span key={tag}>#{tag}</span>
          ))}
        </div>
        <div className="bar">
          {variant !== 0 && stats}
          {actions}
        </div>
      </footer>
    </article>
  )
}
function App() {
  const [variant, select] = useState(1)
  const [compare, setCompare] = useState(() => location.hash === '#porownanie')
  function showCompare(enabled: boolean) {
    setCompare(enabled)
    history.replaceState(null, '', enabled ? '#porownanie' : '#siatka')
  }
  const [item, setItem] = useState(0)
  const [mobile, phone] = useState(false)
  const [original, flip] = useState(false)
  const active = original ? 0 : variant
  return (
    <main className={compare ? 'wide' : ''}>
      <nav>
        <img src="/logo.png" alt="" />
        BookmarkHub <span>/</span> <em>Projekt kart</em>
        <a href="/" target="_blank" rel="noreferrer">
          Aplikacja <ArrowUpRight size={16} />
        </a>
      </nav>
      <div className="heading">
        <h1>Porównanie kart</h1>
        <div className="switch">
          <button aria-pressed={!compare} onClick={() => showCompare(false)}>
            <LayoutGrid />
            Siatka
          </button>
          <button aria-pressed={compare} onClick={() => showCompare(true)}>
            <Columns3 />
            Obok siebie
          </button>
        </div>
      </div>
      <div className="tools">
        {compare
          ? entries.map((post, i) => (
              <button
                key={i}
                aria-pressed={item === i}
                onClick={() => setItem(i)}
              >
                {post.author}
              </button>
            ))
          : designs.map(([name], i) => (
              <button
                key={name}
                aria-pressed={active === i}
                onClick={() => {
                  select(i)
                  flip(false)
                }}
              >
                {i === 0 ? '0' : String.fromCharCode(64 + i)} · {name}
              </button>
            ))}
        {!compare && (
          <button
            className="phone"
            aria-pressed={mobile}
            onClick={() => phone(!mobile)}
          >
            Telefon · 390 px
          </button>
        )}
      </div>
      {!compare && (
        <section className="note" aria-live="polite">
          <div>
            <b>{designs[active][1]}</b>
            {active === 1 && <strong>Polecam</strong>}
            <p>{designs[active][2]}</p>
          </div>
          {variant !== 0 && (
            <button onClick={() => flip(!original)}>
              {original ? 'Wróć do wariantu' : 'Pokaż obecną'}
            </button>
          )}
        </section>
      )}
      {compare ? (
        <div className="compare">
          {designs.map(([name, , info], i) => (
            <section key={name}>
              <h2>
                {i === 0 ? '0' : String.fromCharCode(64 + i)} · {name}
                {i === 1 && <strong>Polecam</strong>}
              </h2>
              <Card variant={i} item={item} />
              <p>{info}</p>
            </section>
          ))}
        </div>
      ) : (
        <div className={'grid' + (mobile ? ' mobile' : '')}>
          {entries.map((post, i) => (
            <Card variant={active} item={i} key={post.id} />
          ))}
        </div>
      )}
      <p className="help">
        Makiety na danych demo. Wersja 0 odwzorowuje aktualny układ. Grafiki są
        przykładowe. Najedź na stopkę lub użyj Tab, aby ją rozjaśnić. Ikony na
        kartach są poglądowe.
      </p>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
