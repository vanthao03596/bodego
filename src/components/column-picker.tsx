import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover'

import { useColumns, useSaveColumns } from '../lib/list-settings'
import { errorMessage } from '../lib/utils'
import { Button } from './button'
import { CheckboxField } from './form-fields'
import { ColumnsIcon } from './icons'
import { Grip, Sortable } from './sortable'
import { toast } from './toaster'
import { t } from '../lib/text'

interface ColumnPickerProps {
  list: string
  columns: ReadonlyArray<{ id: string; header: string; startsHidden?: boolean }>
}

/** Shows, hides and orders the columns of a list. The choice is saved for the person. */
export function ColumnPicker({ list, columns }: ColumnPickerProps) {
  const { ordered, hidden, changed } = useColumns(list, columns)
  const { mutate } = useSaveColumns(list)
  const [first, ...rest] = ordered

  const save = (next: typeof rest, nextHidden: ReadonlySet<string>) =>
    mutate(
      { ordered: next.map(({ id }) => id), hidden: [...nextHidden] },
      { onError: (error) => toast.error(errorMessage(error)) },
    )
  const show = (id: string, shown: boolean) => {
    const next = new Set(hidden)
    if (shown) next.delete(id)
    else next.add(id)
    save(rest, next)
  }

  return (
    <Popover>
      <PopoverTrigger>
        <ColumnsIcon />
        <span className="max-md:sr-only">{t('Cột')}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
        <PopoverTitle>{t('Cột')}</PopoverTitle>
        <div className="grid gap-1">
          <CheckboxField
            className="py-1 pointer-coarse:py-3"
            label={first.header}
            checked
            disabled
            onCheckedChange={() => undefined}
          />
          <Sortable
            label={t('Thứ tự cột')}
            items={rest}
            itemKey={({ id }) => id}
            itemLabel={({ header }) => header}
            onReorder={(next) => save(next, hidden)}
            className="grid gap-1"
            itemClassName="flex items-center justify-between gap-2"
          >
            {({ id, header }) => (
              <>
                <CheckboxField
                  label={header}
                  checked={!hidden.has(id)}
                  onCheckedChange={(shown) => show(id, shown)}
                />
                <Grip label={t('Kéo cột {name}', { name: header })} />
              </>
            )}
          </Sortable>
        </div>
        {changed && (
          <Button
            className="shrink-0"
            onClick={() => mutate(null, { onError: (error) => toast.error(errorMessage(error)) })}
          >
            {t('Về mặc định')}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}
