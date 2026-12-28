import { ComboboxCreate } from '@ui-sdk/react/combobox'
import type { ReactNode } from 'react'

import { PlusIcon } from './icons'
import { t } from '../lib/text'

/** Lets a picker make the record that a search didn't find, in a dialog over the page. */
export interface QuickCreate<T> {
  /** What one of these is called, e.g. "danh mục". */
  noun: string
  dialog: (props: QuickCreateDialogProps<T>) => ReactNode
}

interface QuickCreateDialogProps<T> {
  /** What was searched for, to start the form with. */
  text: string
  onClose: () => void
  onSaved: (item: T) => void
}

/** The dialog of a picker, for the text that nothing was found for. */
export function CreateDialog<T>({
  create,
  ...props
}: QuickCreateDialogProps<T> & { create: QuickCreate<T> }) {
  return create.dialog(props)
}

/** The option of a picker that opens the dialog. */
export function CreateOption({
  noun,
  onCreate,
}: {
  noun: string
  onCreate: (text: string) => void
}) {
  return (
    <ComboboxCreate
      // Without braces it would return, and a promise would keep the list open.
      onCreate={(query) => {
        onCreate(query.trim())
      }}
    >
      {({ query }) => (
        <>
          <PlusIcon />
          <span className="min-w-0 truncate">
            {t('Tạo {noun} “{query}”', { noun, query: query.trim() })}
          </span>
        </>
      )}
    </ComboboxCreate>
  )
}
