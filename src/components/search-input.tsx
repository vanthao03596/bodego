import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'

import { cn } from '../lib/utils'
import { CloseIcon, SearchIcon } from './icons'
import { inputStyles } from './styles'

interface SearchInputProps {
  label: string
  placeholder?: string
  /** The committed value, read from the URL. */
  value: string
  /** Called with the trimmed text once typing pauses (or on Enter). */
  onSearch: (value: string) => void
  className?: string
}

/**
 * A text box whose source of truth is the URL. Keystrokes stay local until
 * typing pauses, then `onSearch` writes them to the URL in one navigation.
 */
export function SearchInput({ label, placeholder, value, onSearch, className }: SearchInputProps) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(value)
  // True from a keystroke until its text is handed to `onSearch`. Only then may
  // the draft replace the URL's value; otherwise the URL wins.
  const [typing, setTyping] = useState(false)
  const committed = useRef(value)

  const type = (text: string) => {
    setDraft(text)
    setTyping(true)
  }

  const commit = () => {
    const next = draft.trim()
    setTyping(false)
    if (next === value) return
    committed.current = next
    onSearch(next)
  }
  const commitAfterPause = useEffectEvent(commit)

  useEffect(() => {
    if (!typing) return
    const timer = setTimeout(() => commitAfterPause(), 300)
    return () => clearTimeout(timer)
  }, [typing, draft])

  // Follow URL changes made elsewhere (the back button, "Clear filters"), even
  // while the box has focus. The one to ignore is our own search landing while
  // the user already types on.
  const followUrl = useEffectEvent((next: string) => {
    if (typing && next === committed.current) return
    committed.current = next
    setTyping(false)
    if (draft.trim() !== next) setDraft(next)
  })
  // oxlint-disable-next-line react/set-state-in-effect -- the URL is the external system here
  useEffect(() => followUrl(value), [value])

  return (
    <form
      role="search"
      className={cn('flex flex-col gap-1', className)}
      onSubmit={(event) => {
        event.preventDefault()
        commit()
      }}
    >
      <label htmlFor={id} className="text-xs font-medium text-gray-600 dark:text-gray-400">
        {label}
      </label>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-gray-400" />
        <input
          ref={inputRef}
          id={id}
          type="search"
          value={draft}
          placeholder={placeholder}
          onChange={(event) => type(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && draft) {
              event.preventDefault()
              type('')
            }
          }}
          className={cn(inputStyles, 'w-full pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden')}
        />
        {draft && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              type('')
              inputRef.current?.focus()
            }}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
          >
            <CloseIcon className="size-3.5" />
          </button>
        )}
      </div>
    </form>
  )
}
