import { FileInput, FileInputDropzone, FileInputTrigger } from '@ui-sdk/react/file-input'
import type { ReactNode } from 'react'

import { toast } from '../../../../components/toaster'
import { counted } from '../../../../lib/format'
import { cn, errorMessage } from '../../../../lib/utils'
import { m } from '../../../../lib/text'
import type { Noun } from '../../../../lib/text'

/* What the dialogs that read an Excel file have in common. */

const MAX_BYTES = 10_000_000

/** Chooses the filled-in file. `name` is the one that is open. */
export function SheetInput({
  name,
  error,
  onChoose,
}: {
  name: string | undefined
  error: Error | null
  onChoose: (file: File) => void
}) {
  return (
    <section aria-labelledby="sheet-open" className="grid gap-3">
      <h3 id="sheet-open" className="text-sm font-semibold">
        {m.products_2_choose_filled_in_file()}
      </h3>
      <FileInput
        accept=".xlsx"
        maxSize={MAX_BYTES}
        // Read at once, so this holds none itself.
        value={[]}
        onValueChange={(files) => files[0] && onChoose(files[0])}
        onReject={([rejected]) =>
          toast.error(
            rejected.reasons.includes('file-too-large')
              ? m.products_file_is_too_large()
              : m.products_only_xlsx_files(),
          )
        }
        // What's in it is announced once it has been read.
        announcement={() => null}
        className="max-w-none"
      >
        <FileInputDropzone className="flex-row flex-wrap justify-start gap-3 p-4 text-start">
          <FileInputTrigger className="mt-0! bg-surface">
            {name === undefined ? m.products_choose_file() : m.products_choose_another_file()}
          </FileInputTrigger>
          <p className="min-w-0 text-sm break-words">
            {name ?? m.products_or_drop_xlsx_file_here()}
          </p>
        </FileInputDropzone>
      </FileInput>
      <SheetError error={error} />
    </section>
  )
}

export const SheetError = ({ error }: { error: Error | null }) =>
  error && (
    <p role="alert" className="text-sm text-danger">
      {errorMessage(error)}
    </p>
  )

export const IgnoredColumns = ({ children }: { children: string }) => (
  <p className="rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning">{children}</p>
)

/** What's wrong with the file. `place` is the column, or empty for a whole line. */
export function SheetProblems({
  problems,
  total,
}: {
  problems: ReadonlyArray<{ line: number; place: string; message: string }>
  total: number
}) {
  if (problems.length === 0) return null
  return (
    <div className="grid gap-1.5">
      <h4 className="font-medium">{m.products_mistakes()}</h4>
      <ul className="grid max-h-40 gap-1 overflow-y-auto rounded-md border border-border px-3 py-2">
        {problems.map(({ line, place, message }) => (
          <li key={`${line} ${place} ${message}`} className="break-words">
            <span className="text-muted-foreground">
              {m.products_row_line({ line })}
              {place && `, ${place}`}:
            </span>{' '}
            {message}
          </li>
        ))}
      </ul>
      <Rest shown={problems.length} total={total} noun={m.noun_mistake} />
    </div>
  )
}

/** A table that scrolls in the dialog, of the first rows out of `total`. */
export function SheetTable({
  label,
  headings,
  shown,
  total,
  noun,
  className,
  children,
}: {
  label: string
  headings: ReadonlyArray<{ text: string; className?: string }>
  shown: number
  total: number
  noun: Noun
  className?: string
  children: ReactNode
}) {
  return (
    <div className="grid gap-1.5">
      <div
        // A box that scrolls can be reached with the keyboard.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        role="region"
        aria-label={label}
        className="max-h-72 overflow-auto rounded-md border border-border"
      >
        <table className={cn('w-full table-fixed text-left', className)}>
          <thead className="text-xs text-muted-foreground *:*:sticky *:*:top-0 *:*:bg-surface">
            <tr>
              {headings.map((heading) => (
                <th
                  key={heading.text}
                  scope="col"
                  className={cn('px-3 py-2 font-medium', heading.className)}
                >
                  {heading.text}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-divider align-top *:*:break-words">{children}</tbody>
        </table>
      </div>
      <Rest shown={shown} total={total} noun={noun} />
    </div>
  )
}

const Rest = ({ shown, total, noun }: { shown: number; total: number; noun: Noun }) =>
  total > shown && (
    <p className="text-muted-foreground">
      {m.products_showing_first_of({
        count: counted(shown),
        noun: noun({ count: shown }),
        total: counted(total),
      })}
    </p>
  )
