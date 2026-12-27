import { useRef, useState } from 'react'

import { Button } from '../../../../components/button'
import { ConfirmDialog } from '../../../../components/confirm-dialog'
import { ChoiceField, TextField } from '../../../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../../../components/icons'
import { Input } from '../../../../components/input'
import { Grip, Sortable } from '../../../../components/sortable'
import { useColorOf } from '../../../../features/colors/api'
import { ColorDialog } from '../../../../features/colors/color-dialog'
import { Swatch } from '../../../../features/colors/swatch'
import { optionDisplayLabels, optionDisplays } from '../../../../features/products/model'
import type { OptionDisplay } from '../../../../features/products/model'
import { formatCount } from '../../../../lib/format'
import {
  addOption,
  addValue,
  MAX_VARIANTS,
  removeOption,
  removeValue,
  renameOption,
  renameValue,
  reorderOptions,
  reorderValues,
  showOptionAs,
} from '../../../../features/products/variants'
import type { Options, OptionState } from '../../../../features/products/variants'

export type ChangeVariants = (next: (state: OptionState) => OptionState) => void

/** "S, M, L" as separate values. */
const split = (text: string) =>
  [...new Set(text.split(/[,;\n\t]/).map((value) => value.trim()))].filter(Boolean)

interface OptionEditorProps {
  options: Options
  variantCount: number
  /** How many saved variants the product would lose without this option. */
  lossOf: (index: number) => number
  errorOf: (index: number) => string | undefined
  change: ChangeVariants
  disabled: boolean
}

/** What customers choose, such as size and color, with the values of each in order. */
export function OptionEditor({
  options,
  variantCount,
  lossOf,
  errorOf,
  change,
  disabled,
}: OptionEditorProps) {
  const [removing, setRemoving] = useState<number | null>(null)
  // Names change while they're typed and places while they're dragged, so neither is a key.
  const [kept, setKept] = useState<ReadonlyArray<number>>([])
  const next = Math.max(-1, ...kept) + 1
  const keys = options.map((_, index) => kept[index] ?? next + index)
  const remove = (index: number) => {
    setKept(keys.toSpliced(index, 1))
    change((state) => removeOption(state, index))
  }

  return (
    <>
      {options.length > 0 && (
        <Sortable
          label="Thứ tự phân loại"
          items={options.map((option, index) => ({ option, index }))}
          itemKey={({ index }) => String(keys[index])}
          itemLabel={({ option }) => option.name}
          onReorder={(items) => {
            const order = items.map(({ index }) => index)
            setKept(order.map((index) => keys[index]))
            change((state) => reorderOptions(state, order))
          }}
          disabled={disabled || options.length < 2}
          className="grid gap-3"
          itemClassName="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-md border border-border bg-surface p-3"
        >
          {({ option, index }) => (
            <OptionRow
              option={option}
              index={index}
              error={errorOf(index)}
              movable={options.length > 1}
              change={change}
              disabled={disabled}
              onRemove={() => (lossOf(index) > 0 ? setRemoving(index) : remove(index))}
            />
          )}
        </Sortable>
      )}
      {options.length < 3 && (
        <NewOption options={options} variantCount={variantCount} change={change} />
      )}
      {removing !== null && options[removing] && (
        <ConfirmDialog
          title={`Bỏ phân loại ${options[removing].name}?`}
          description={`Các biến thể chỉ khác nhau ở phân loại này sẽ gộp làm một. ${formatCount(lossOf(removing))} biến thể sẽ bị xóa cùng tồn kho khi bạn lưu sản phẩm.`}
          confirmLabel="Bỏ và gộp"
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            remove(removing)
            setRemoving(null)
          }}
        />
      )}
    </>
  )
}

function OptionRow({
  option,
  index,
  error,
  movable,
  change,
  disabled,
  onRemove,
}: {
  option: Options[number]
  index: number
  error?: string
  movable: boolean
  change: ChangeVariants
  disabled: boolean
  onRemove: () => void
}) {
  const [draft, setDraft] = useState('')
  const colorOf = useColorOf()
  const newValue = useRef<HTMLInputElement>(null)
  const add = () => {
    const values = split(draft)
    if (values.length > 0) {
      change((state) => values.reduce((next, value) => addValue(next, index, value), state))
    }
    setDraft('')
  }

  return (
    <>
      <div className="flex flex-wrap items-end gap-2">
        {movable && <Grip label={`Kéo phân loại ${option.name}`} className="pointer-fine:mb-0.5" />}
        <TextField
          label="Tên phân loại"
          autoComplete="off"
          className="w-44 min-w-0 flex-1 sm:max-w-56"
          error={error}
          value={option.name}
          onChange={(event) => change((state) => renameOption(state, index, event.target.value))}
        />
        <Button
          variant="ghost"
          size="sm"
          className="sm:order-last sm:ml-auto pointer-fine:mb-0.5"
          aria-label={`Bỏ phân loại ${option.name}`}
          onClick={onRemove}
        >
          <CloseIcon />
        </Button>
        <ChoiceField
          label="Kiểu hiển thị"
          className="w-full sm:w-48"
          options={optionDisplays}
          labels={optionDisplayLabels}
          value={option.display}
          onValueChange={(display) =>
            display && change((state) => showOptionAs(state, index, display))
          }
          disabled={disabled}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Sortable
          label={`Thứ tự giá trị của ${option.name}`}
          grid
          items={option.values}
          itemKey={(value) => value}
          itemLabel={(value) => value}
          onReorder={(values) => change((state) => reorderValues(state, index, values))}
          disabled={disabled || option.values.length < 2}
          className="contents"
          itemClassName="min-w-0"
        >
          {(value) => (
            <ValueChip
              value={value}
              display={option.display}
              movable={option.values.length > 1}
              onRename={(next) => change((state) => renameValue(state, index, value, next))}
              onRemove={() => {
                change((state) => removeValue(state, index, value))
                newValue.current?.focus()
              }}
              onEnter={() => newValue.current?.focus()}
            />
          )}
        </Sortable>
        <Input
          ref={newValue}
          aria-label={`Giá trị mới cho ${option.name}`}
          placeholder="Thêm giá trị"
          autoComplete="off"
          enterKeyHint="done"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={add}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            add()
          }}
          className="w-32"
        />
      </div>
      {option.display === 'image' && (
        <p className="text-xs text-muted-foreground">
          Lấy ảnh đã chọn cho biến thể ở bảng bên dưới. Giá trị chưa có ảnh hiện bằng chữ.
        </p>
      )}
      {option.display === 'color' && option.values.some((value) => !colorOf(value)) && (
        <p className="text-xs text-muted-foreground">
          Bấm dấu cộng để chọn màu. Giá trị chưa có màu hiện bằng chữ.
        </p>
      )}
    </>
  )
}

/** Renames when the box is left, so half-typed names never reach the variants. */
function ValueChip({
  value,
  display,
  movable,
  onRename,
  onRemove,
  onEnter,
}: {
  value: string
  display: OptionDisplay
  movable: boolean
  onRename: (next: string) => void
  onRemove: () => void
  onEnter: () => void
}) {
  const [draft, setDraft] = useState(value)
  const commit = () => {
    const next = draft.trim()
    if (next && next !== value) onRename(next)
    // If the name was taken nothing changed, and this puts the old one back.
    setDraft(value)
  }
  return (
    <span className="flex h-8 max-w-full items-center rounded-md border border-input bg-surface pointer-coarse:h-11">
      {movable && <Grip label={`Kéo ${value}`} />}
      {display === 'color' && <ValueColor value={value} />}
      <Input
        aria-label={`Giá trị ${value}`}
        autoComplete="off"
        size={Math.max(draft.length, 2)}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          onEnter() // Leaving the box renames.
        }}
        className="[field-sizing:content] h-7.5 w-auto max-w-48 min-w-0 border-transparent bg-transparent px-1 not-in-[:has(>button+input)]:pl-3"
      />
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Bỏ ${value}`}
        onClick={onRemove}
        className="shrink-0"
      >
        <CloseIcon className="size-3.5" />
      </Button>
    </span>
  )
}

/** The color of a value, shared by all products, and the way to change it. */
function ValueColor({ value }: { value: string }) {
  const color = useColorOf()(value)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        aria-label={color ? `Đổi màu của ${value}` : `Chọn màu cho ${value}`}
        onClick={() => setOpen(true)}
        className="size-7 shrink-0 p-0 pointer-coarse:size-11"
      >
        {color ? (
          <Swatch color={color} className="size-5" />
        ) : (
          <span className="grid size-5 place-items-center rounded-full border border-dashed border-input text-muted-foreground">
            <PlusIcon className="size-3" />
          </span>
        )}
      </Button>
      {open && <ColorDialog color={color} value={value} onClose={() => setOpen(false)} />}
    </>
  )
}

function NewOption({
  options,
  variantCount,
  change,
}: {
  options: Options
  variantCount: number
  change: ChangeVariants
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [values, setValues] = useState('')
  const opener = useRef<HTMLButtonElement>(null)
  const first = useRef<HTMLInputElement>(null)
  const list = split(values)
  const total = variantCount * list.length
  const taken = options.some((option) => option.name === name.trim())
  const ready = name.trim() !== '' && list.length > 0 && !taken && total <= MAX_VARIANTS

  /** The focus goes along: what was pressed isn't there anymore. */
  const show = (next: boolean) => {
    setOpen(next)
    requestAnimationFrame(() => (next ? first : opener).current?.focus())
  }

  const add = () => {
    if (!ready) return
    change((state) => addOption(state, name.trim(), list))
    show(false)
    setName('')
    setValues('')
  }

  if (!open) {
    return (
      <Button ref={opener} className="justify-self-start" onClick={() => show(true)}>
        <PlusIcon />
        Thêm phân loại
      </Button>
    )
  }
  return (
    // Enter adds the option instead of submitting the product.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the keys come from its inputs
    <div
      role="group"
      aria-label="Phân loại mới"
      className="grid gap-3 rounded-md border border-dashed border-border-strong p-3"
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
        event.preventDefault()
        add()
      }}
    >
      <div className="grid items-start gap-3 sm:grid-cols-[14rem_minmax(0,1fr)]">
        <TextField
          ref={first}
          label="Tên"
          placeholder="Kích cỡ"
          autoComplete="off"
          error={taken ? 'Đã có phân loại tên này.' : undefined}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <TextField
          label="Các giá trị, cách nhau bằng dấu phẩy"
          placeholder="S, M, L"
          autoComplete="off"
          error={
            total > MAX_VARIANTS
              ? `Mỗi sản phẩm có tối đa ${MAX_VARIANTS} biến thể, thế này là ${formatCount(total)}.`
              : undefined
          }
          value={values}
          onChange={(event) => setValues(event.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={add} disabled={!ready}>
          Thêm
        </Button>
        <Button variant="ghost" onClick={() => show(false)}>
          Hủy
        </Button>
        {ready && (
          <span role="status" className="text-sm text-muted-foreground">
            Sản phẩm sẽ có {formatCount(total)} biến thể.
          </span>
        )}
      </div>
    </div>
  )
}
