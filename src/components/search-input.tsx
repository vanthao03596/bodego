import { Field, FieldLabel } from '@ui-sdk/react/field'
import { Input, InputClear, InputGroup } from '@ui-sdk/react/input'
import { useEffect, useEffectEvent, useRef, useState } from 'react'

import { CloseIcon, SearchIcon } from './icons'
import { t } from '../lib/text'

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
      className={className}
      onSubmit={(event) => {
        event.preventDefault()
        commit()
      }}
    >
      <Field>
        <FieldLabel>{label}</FieldLabel>
        <InputGroup>
          <SearchIcon className="size-4 shrink-0" />
          <Input
            type="search"
            value={draft}
            placeholder={placeholder}
            onValueChange={type}
            className="[&::-webkit-search-cancel-button]:hidden"
          />
          <InputClear aria-label={t('Xóa từ khóa')}>
            <CloseIcon className="size-3.5" />
          </InputClear>
        </InputGroup>
      </Field>
    </form>
  )
}
