import { useEffect, useRef, useState } from 'react'
import { keepInView } from './helpers'

type Item = { title: string; pgn: string }

type Props = {
  items: Item[]
  /** Index of the chosen item, or null for "any" (only when `anyLabel` is set). */
  current: number | null
  anyLabel?: string
  onPick: (i: number | null) => void
}

/** Dropdown of variations: a popover list with a title and (optionally) the full PGN per entry. */
export function LinePicker({ items, current, anyLabel, onPick }: Props) {
  const btn = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; right: number; width: number; maxHeight: number } | null>(null)
  const [showPgn, setShowPgn] = useState(() => localStorage.getItem('showPgn') !== '0')

  const close = () => setPos(null)

  function toggle() {
    if (pos) return close()
    const r = btn.current!.getBoundingClientRect()
    const width = Math.min(420, window.innerWidth - 24)
    setPos({
      top: r.bottom + 6,
      right: Math.max(12, window.innerWidth - r.right),
      width,
      maxHeight: Math.max(160, window.innerHeight - r.bottom - 18),
    })
  }

  useEffect(() => {
    if (!pos) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!list.current?.contains(t) && !btn.current?.contains(t)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    const onScroll = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) close()
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    // Mobile browsers fire resize when the address bar hides, so only a width change closes the list.
    let width = window.innerWidth
    const onResize = () => {
      if (window.innerWidth !== width) close()
      width = window.innerWidth
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [pos])

  useEffect(() => {
    if (pos) keepInView(list.current?.querySelector('.on'))
  }, [pos])

  const label = current === null ? (anyLabel ?? '') : `#${current + 1}`

  return (
    <>
      <button
        ref={btn}
        className="linepick"
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={pos !== null}
        title="Choose a variation"
      >
        <span>Variation</span>
        <b>{label}</b>
        <span className="caret" aria-hidden>
          ▾
        </span>
      </button>
      {pos && (
        <div
          ref={list}
          className="linelist"
          role="listbox"
          style={{ top: pos.top, right: pos.right, width: pos.width, maxHeight: pos.maxHeight }}
        >
          <div className="lineitems">
            {anyLabel && (
              <button
                role="option"
                aria-selected={current === null}
                className={`lineitem${current === null ? ' on' : ''}`}
                onClick={() => {
                  onPick(null)
                  close()
                }}
              >
                <span className="num">*</span>
                <span className="txt">
                  <strong>{anyLabel}</strong>
                  {showPgn && <small>The opponent picks a random line.</small>}
                </span>
              </button>
            )}
            {items.map((it, i) => (
              <button
                key={i}
                role="option"
                aria-selected={current === i}
                className={`lineitem${current === i ? ' on' : ''}`}
                onClick={() => {
                  onPick(i)
                  close()
                }}
              >
                <span className="num">{i + 1}</span>
                <span className="txt">
                  <strong>{it.title}</strong>
                  {showPgn && <small>{it.pgn}</small>}
                </span>
              </button>
            ))}
          </div>
          <label className="linefoot">
            <input
              type="checkbox"
              checked={showPgn}
              onChange={(e) => {
                setShowPgn(e.target.checked)
                localStorage.setItem('showPgn', e.target.checked ? '1' : '0')
              }}
            />
            Show PGNs
          </label>
        </div>
      )}
    </>
  )
}
