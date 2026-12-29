import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { SelectField, TextareaField } from '../../../../components/form-fields'
import { CloseIcon } from '../../../../components/icons'
import { ButtonLink } from '../../../../components/links'
import { NumberField } from '../../../../components/number-input'
import { RecordPicker, RecordsPicker } from '../../../../components/record-picker'
import { toast } from '../../../../components/toaster'
import type { Category } from '../../../../features/categories/api'
import { blankSpec, isBlankSpec } from '../../../../features/products/model'
import type { SpecForm } from '../../../../features/products/model'
import { allSpecsQuery, specLabel, specsResource } from '../../../../features/specs/api'
import type { Spec } from '../../../../features/specs/api'
import { SpecPicker } from '../../../../features/specs/spec-picker'
import { counted } from '../../../../lib/format'
import { errorMessage } from '../../../../lib/utils'
import { m } from '../../../../lib/text'

interface SpecFieldsProps {
  /** Its template says which boxes there are. */
  category: Category | undefined
  /** The ones that are filled in, in the order of their ids. */
  value: ReadonlyArray<SpecForm>
  /** Gets them as they are by then: a value that is being made can arrive after other boxes were filled in. */
  onChange: (update: (now: ReadonlyArray<SpecForm>) => Array<SpecForm>) => void
  errorOf: (index: number) => string | undefined
  disabled: boolean
}

/** A box for each spec in the template of the category, and for the others that are filled in. */
export function SpecFields({ category, value, onChange, errorOf, disabled }: SpecFieldsProps) {
  const { data: specs } = useSuspenseQuery(allSpecsQuery)
  const specOf = new Map(specs.items.map((spec) => [spec.id, spec]))
  // Added here, and still empty.
  const [added, setAdded] = useState<ReadonlyArray<number>>([])

  const groups = category?.groups ?? []
  const template = groups.flatMap((group) => group.specs)
  const inTemplate = new Set(template.map(({ id }) => id))
  const filled = new Map(value.map((spec, index) => [spec.id, index]))
  const others = [...new Set([...value.map(({ id }) => id), ...added])].filter(
    (id) => !inTemplate.has(id),
  )
  const missing = template
    .filter(({ id, needed }) => needed && !filled.has(id))
    .flatMap(({ id }) => specOf.get(id)?.name ?? [])

  const change = (next: SpecForm) =>
    onChange((now) => {
      const rest = now.filter(({ id }) => id !== next.id)
      return (isBlankSpec(next) ? rest : [...rest, next]).toSorted((a, b) => a.id - b.id)
    })
  const field = (id: number, needed = false) => {
    const spec = specOf.get(id)
    if (!spec) return null
    const index = filled.get(id)
    return (
      <SpecField
        spec={spec}
        needed={needed}
        value={index === undefined ? blankSpec(id) : value[index]}
        onValueChange={change}
        error={index === undefined ? undefined : errorOf(index)}
        disabled={disabled}
      />
    )
  }

  return (
    <>
      {!category && (
        <p className="text-sm text-muted-foreground">{m.products_choose_category_to_see_boxes()}</p>
      )}
      {category && groups.length === 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
          <p>{m.products_category_has_no_spec_template({ name: category.name })}</p>
          {!disabled && (
            <ButtonLink to="/categories/$categoryId" params={{ categoryId: category.id }} size="sm">
              {m.products_make_template()}
            </ButtonLink>
          )}
        </div>
      )}
      {missing.length > 0 && !disabled && (
        <p role="status" className="rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning">
          {m.products_boxes_still_to_fill({
            count: counted(missing.length),
            names: missing.join(', '),
          })}
        </p>
      )}
      {groups.map((group) => (
        <div key={group.name} role="group" aria-label={group.name} className="grid gap-3">
          <SpecGroupTitle title={group.name} />
          <div className="grid items-start gap-4 sm:grid-cols-2">
            {group.specs.map(({ id, needed }) => (
              <div key={id} className="grid min-w-0">
                {field(id, needed)}
              </div>
            ))}
          </div>
        </div>
      ))}
      {others.length > 0 && (
        <div role="group" aria-label={m.products_other_specs()} className="grid gap-3">
          <SpecGroupTitle
            title={m.products_other_specs()}
            description={m.products_not_in_categorys_template()}
          />
          <div className="grid items-start gap-4 sm:grid-cols-2">
            {others.map((id) => (
              <div key={id} className="flex min-w-0 items-start gap-2">
                <div className="min-w-0 flex-1">{field(id)}</div>
                {!disabled && (
                  <Button
                    variant="ghost"
                    className="mt-label"
                    aria-label={m.remove_name({ name: specOf.get(id)?.name ?? '' })}
                    onClick={() => {
                      setAdded(added.filter((one) => one !== id))
                      change(blankSpec(id))
                    }}
                  >
                    <CloseIcon />
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {!disabled && (
        <SpecPicker
          label={m.products_add_another_spec()}
          exclude={[...inTemplate, ...others]}
          onPick={({ id }) => setAdded([...added, id])}
        />
      )}
    </>
  )
}

export function SpecGroupTitle({ title, description }: { title: string; description?: string }) {
  return (
    <div>
      <h3 className="text-sm font-semibold">{title}</h3>
      {description && <p className="text-sm text-muted-foreground">{description}</p>}
    </div>
  )
}

function SpecField({
  spec,
  needed,
  value,
  onValueChange,
  error,
  disabled,
}: {
  spec: Spec
  needed: boolean
  value: SpecForm
  onValueChange: (value: SpecForm) => void
  error?: string
  disabled: boolean
}) {
  const addValue = useMutation(specsResource.action<{ name: string }>(spec.id, 'values'))
  const add = {
    noun: m.noun_value,
    onAdd: (name: string) =>
      addValue.mutate(
        { name },
        {
          onSuccess: (saved) => {
            const known = new Set(spec.values.map(({ id }) => id))
            // It answers with the whole spec. Someone else may have added the same one.
            const made =
              saved.values.find(({ id }) => !known.has(id)) ??
              saved.values.find((one) => one.name.toLowerCase() === name.toLowerCase())
            if (!made) return
            onValueChange({
              ...value,
              valueIds: spec.type === 'choices' ? [...value.valueIds, made.id] : [made.id],
            })
          },
          onError: (failure) => toast.error(errorMessage(failure)),
        },
      ),
  }
  const label = specLabel(spec)
  const emptyLabel = needed ? m.should_be_filled_in() : m.products_not_filled_in()

  if (spec.type === 'choice') {
    return (
      <RecordPicker
        label={label}
        emptyLabel={emptyLabel}
        options={spec.values}
        value={value.valueIds.at(0) ?? null}
        onValueChange={(id) => onValueChange({ ...value, valueIds: id === null ? [] : [id] })}
        add={add}
        disabled={disabled || addValue.isPending}
      />
    )
  }
  if (spec.type === 'choices') {
    return (
      <RecordsPicker
        label={label}
        emptyLabel={emptyLabel}
        options={spec.values}
        value={value.valueIds}
        onValueChange={(valueIds) => onValueChange({ ...value, valueIds })}
        add={add}
        disabled={disabled || addValue.isPending}
      />
    )
  }
  if (spec.type === 'number') {
    return (
      <NumberField
        label={label}
        kind="percent"
        placeholder={emptyLabel}
        value={value.number}
        onValueChange={(number) => onValueChange({ ...value, number })}
        error={error}
        disabled={disabled}
      />
    )
  }
  if (spec.type === 'boolean') {
    return (
      <SelectField
        label={label}
        options={[
          { value: '', label: emptyLabel },
          { value: 'yes', label: m.yes() },
          { value: 'no', label: m.no() },
        ]}
        value={value.yes}
        onValueChange={(yes) => onValueChange({ ...value, yes })}
        disabled={disabled}
      />
    )
  }
  return (
    <TextareaField
      label={label}
      rows={1}
      placeholder={emptyLabel}
      value={value.text}
      onChange={(event) => onValueChange({ ...value, text: event.target.value })}
      error={error}
      disabled={disabled}
    />
  )
}
