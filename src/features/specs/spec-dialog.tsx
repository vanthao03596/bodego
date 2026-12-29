import { useMutation } from '@tanstack/react-query'
import { useRef } from 'react'
import { Controller, useWatch } from 'react-hook-form'

import { FormDialog } from '../../components/form-dialog'
import { ChoiceField, FormCheckboxField, TextField } from '../../components/form-fields'
import { Input } from '../../components/input'
import type { QuickCreate } from '../../components/quick-create'
import { Sortable } from '../../components/sortable'
import { toast } from '../../components/toaster'
import { ValueChip } from '../../components/value-chip'
import { withSeen } from '../../lib/crud/seen'
import { formatCount } from '../../lib/format'
import { useZodForm } from '../../lib/use-zod-form'
import {
  addValues,
  canFilter,
  hasValues,
  specFormSchema,
  specTypeLabels,
  specTypes,
  specsResource,
} from './api'
import type { Spec } from './api'
import { t } from '../../lib/text'

interface SpecDialogProps {
  /** The spec to edit, or null for a new one. */
  spec: Spec | null
  /** What a new one is called at first. */
  text?: string
  onClose: () => void
  onSaved?: (spec: Spec) => void
}

export function SpecDialog({ spec, text = '', onClose, onSaved }: SpecDialogProps) {
  const create = useMutation(specsResource.mutations.create())
  const update = useMutation(specsResource.mutations.update(spec?.id ?? 0))
  const save = spec ? update : create
  const done = {
    onSuccess: (saved: Spec) => {
      onClose()
      onSaved?.(saved)
      toast.success(t('Đã lưu {name}.', { name: saved.name }))
    },
  }
  const {
    register,
    control,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: specFormSchema,
    values: {
      name: spec?.name ?? text,
      type: spec?.type ?? 'choice',
      unit: spec?.unit ?? '',
      // A text can't filter, but may become a choice.
      filter: !spec || spec.filter || !canFilter(spec.type),
      values: spec?.values ?? [],
      more: '',
    },
    record: spec ?? undefined,
    serverError: save.error,
    // The type decides about the unit and the values, so all of it goes.
    onSubmit: (input, _changes, _reset, opened) =>
      spec ? update.mutate(withSeen(input, opened), done) : create.mutate(input, done),
  })
  const type = useWatch({ control, name: 'type' })

  return (
    <FormDialog
      title={spec ? t('Sửa thông số') : t('Thêm thông số')}
      submitLabel={t('Lưu')}
      wide
      pending={save.isPending}
      error={save.error}
      disabled={!isDirty && !text}
      onSubmit={submit}
      onClose={onClose}
    >
      {spec && spec.productCount > 0 && (
        <p className="text-sm text-muted-foreground">
          {t('{count} sản phẩm đang có thông số này và sẽ đổi theo.', {
            count: formatCount(spec.productCount),
          })}
        </p>
      )}
      <TextField
        label={t('Tên')}
        placeholder={t('Chất liệu')}
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Controller
          control={control}
          name="type"
          render={({ field: { onChange, ...field } }) => (
            <ChoiceField
              label={t('Cách nhập')}
              options={specTypes}
              labels={specTypeLabels}
              error={errors.type?.message}
              onValueChange={onChange}
              {...field}
            />
          )}
        />
        {type === 'number' && (
          <TextField
            label={t('Đơn vị')}
            placeholder="cm"
            autoComplete="off"
            error={errors.unit?.message}
            {...register('unit')}
          />
        )}
      </div>
      {hasValues(type) && (
        <Controller
          control={control}
          name="values"
          render={({ field }) => (
            <Controller
              control={control}
              name="more"
              render={({ field: more }) => (
                <ValuesEditor
                  values={field.value}
                  onValuesChange={field.onChange}
                  text={more.value}
                  onTextChange={more.onChange}
                />
              )}
            />
          )}
        />
      )}
      {canFilter(type) && (
        <FormCheckboxField
          control={control}
          name="filter"
          label={t('Khách lọc được theo thông số này')}
          hint={t('Hiện trong bộ lọc của trang bán hàng khi có sản phẩm đã điền.')}
        />
      )}
      {errors.values?.message && (
        <p role="alert" className="text-xs text-danger">
          {errors.values.message}
        </p>
      )}
    </FormDialog>
  )
}

type Values = Array<{ id: number; name: string }>

function ValuesEditor({
  values,
  onValuesChange,
  text,
  onTextChange,
}: {
  values: Values
  onValuesChange: (values: Values) => void
  text: string
  onTextChange: (text: string) => void
}) {
  const box = useRef<HTMLInputElement>(null)
  return (
    <div role="group" aria-label={t('Các giá trị')} className="grid gap-2">
      <span aria-hidden="true" className="text-sm font-medium">
        {t('Các giá trị')}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <Sortable
          label={t('Thứ tự giá trị')}
          grid
          items={values}
          itemKey={({ name }) => name}
          itemLabel={({ name }) => name}
          onReorder={onValuesChange}
          disabled={values.length < 2}
          className="contents"
          itemClassName="min-w-0"
        >
          {(value) => (
            <ValueChip
              value={value.name}
              movable={values.length > 1}
              onRename={(name) => {
                if (values.some((one) => one !== value && one.name === name)) return
                onValuesChange(values.map((one) => (one === value ? { ...one, name } : one)))
              }}
              onRemove={() => {
                onValuesChange(values.filter((one) => one !== value))
                box.current?.focus()
              }}
              onEnter={() => box.current?.focus()}
            />
          )}
        </Sortable>
        <Input
          ref={box}
          aria-label={t('Giá trị mới')}
          placeholder={t('Thêm giá trị, rồi nhấn Enter')}
          autoComplete="off"
          enterKeyHint="done"
          value={text}
          onChange={(event) => onTextChange(event.target.value)}
          onKeyDown={(event) => {
            // With nothing typed, it saves the form as in any other box.
            if (event.key !== 'Enter' || !text.trim()) return
            event.preventDefault()
            onValuesChange(addValues(values, text))
            onTextChange('')
          }}
          className="min-w-40 flex-1"
        />
      </div>
    </div>
  )
}

/** For a picker of specs. */
export const createSpec: QuickCreate<Spec> = {
  noun: t('thông số // noun'),
  dialog: (props) => <SpecDialog spec={null} {...props} />,
}
