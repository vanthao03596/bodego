import { useSuspenseQuery } from '@tanstack/react-query'
import { Controller } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { CheckboxField, TextField } from '../../../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../../../components/icons'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../../../components/menu'
import { FormFooter } from '../../../../components/record'
import { Grip, Sortable } from '../../../../components/sortable'
import { Card, EmptyState } from '../../../../components/ui'
import { allCategoriesQuery } from '../../../../features/categories/api'
import type { Category, SpecGroup } from '../../../../features/categories/api'
import {
  mergeTemplate,
  newKey,
  startersOf,
  templateFormSchema,
  toTemplateForm,
} from '../../../../features/categories/template'
import type { GroupForm } from '../../../../features/categories/template'
import { allSpecsQuery, specTypeLabels } from '../../../../features/specs/api'
import type { Spec } from '../../../../features/specs/api'
import { SpecPicker } from '../../../../features/specs/spec-picker'
import { useCan } from '../../../../lib/auth/auth'
import { useZodForm } from '../../../../lib/use-zod-form'
import { t } from '../../../../lib/text'

/** Which specs the products of a category have, in groups. */
export function TemplateForm({
  category,
  saving,
  error,
  onSubmit,
}: {
  category: Category
  saving: boolean
  error: Error | null
  onSubmit: (
    groups: Array<SpecGroup>,
    reset: (saved: Category) => void,
    opened: Category | undefined,
  ) => void
}) {
  const canEdit = useCan('products.edit')
  const {
    control,
    submit,
    discard,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: templateFormSchema,
    values: toTemplateForm(category.groups),
    record: category,
    serverError: error,
    onSubmit: ({ groups }, _changes, reset, opened) =>
      onSubmit(groups, (saved) => reset(toTemplateForm(saved.groups)), opened),
  })

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={saving || !canEdit} className="min-w-0">
        <Controller
          control={control}
          name="groups"
          render={({ field }) => (
            <Groups
              category={category}
              groups={field.value}
              onGroupsChange={field.onChange}
              errorOf={(index) => errors.groups?.[index]?.name?.message}
              disabled={saving || !canEdit}
            />
          )}
        />
        {errors.groups?.message && (
          <p role="alert" className="mt-4 text-sm text-danger">
            {errors.groups.message}
          </p>
        )}
      </fieldset>
      <FormFooter
        needs="products.edit"
        dirty={isDirty}
        saving={saving}
        error={error}
        submitLabel={t('Lưu mẫu')}
        onDiscard={discard}
      />
    </form>
  )
}

function Groups({
  category,
  groups,
  onGroupsChange,
  errorOf,
  disabled,
}: {
  category: Category
  groups: Array<GroupForm>
  onGroupsChange: (groups: Array<GroupForm>) => void
  errorOf: (index: number) => string | undefined
  disabled: boolean
}) {
  const { data: specs } = useSuspenseQuery(allSpecsQuery)
  const specOf = new Map(specs.items.map((spec) => [spec.id, spec]))
  const used = groups.flatMap((group) => group.specs.map(({ id }) => id))
  const addGroup = (
    <Button
      onClick={() => onGroupsChange([...groups, { key: newKey(groups), name: '', specs: [] }])}
    >
      <PlusIcon />
      {t('Thêm nhóm')}
    </Button>
  )
  const ready = (
    <ReadyMade
      category={category}
      specs={specs.items}
      onPick={(added) => onGroupsChange(mergeTemplate(groups, added))}
    />
  )

  if (groups.length === 0) {
    return (
      <EmptyState
        title={t('Danh mục này chưa có mẫu')}
        description={
          disabled ? undefined : t('Bắt đầu từ mẫu có sẵn rồi thêm bớt, hoặc tự lập từng nhóm.')
        }
        action={
          !disabled && (
            <div className="flex flex-wrap justify-center gap-2">
              {ready}
              {addGroup}
            </div>
          )
        }
      />
    )
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-page">
      <Sortable
        label={t('Thứ tự nhóm')}
        items={groups}
        itemKey={({ key }) => key}
        itemLabel={({ name }) => name || t('nhóm chưa có tên')}
        onReorder={onGroupsChange}
        disabled={disabled || groups.length < 2}
        className="grid grid-cols-[minmax(0,1fr)] gap-page"
      >
        {(group, index) => (
          <Group
            group={group}
            specOf={specOf}
            used={used}
            movable={!disabled && groups.length > 1}
            error={errorOf(index)}
            disabled={disabled}
            onChange={(next) =>
              onGroupsChange(groups.map((one) => (one.key === group.key ? next : one)))
            }
            onRemove={() => onGroupsChange(groups.filter(({ key }) => key !== group.key))}
          />
        )}
      </Sortable>
      {!disabled && (
        <div className="flex flex-wrap gap-2">
          {addGroup}
          {ready}
        </div>
      )}
    </div>
  )
}

/** Adds the specs of a starting template, or of another category. */
function ReadyMade({
  category,
  specs,
  onPick,
}: {
  category: Category
  specs: ReadonlyArray<Spec>
  onPick: (groups: Array<SpecGroup>) => void
}) {
  const { data: categories } = useSuspenseQuery(allCategoriesQuery)
  const others = categories.items.filter(
    ({ id, groups }) => id !== category.id && groups.length > 0,
  )
  const starters = startersOf(specs)
  if (starters.length + others.length === 0) return null
  return (
    <Menu>
      <MenuTrigger>{t('Lấy từ mẫu có sẵn')}</MenuTrigger>
      <MenuContent>
        {starters.map(({ name, groups }) => (
          <MenuItem key={name} value={name} onSelect={() => onPick(groups)}>
            {t('Mẫu {name}', { name })}
          </MenuItem>
        ))}
        {others.map(({ id, name, groups }) => (
          <MenuItem key={id} value={String(id)} onSelect={() => onPick(groups)}>
            {t('Chép từ danh mục {name}', { name })}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}

function Group({
  group,
  specOf,
  used,
  movable,
  error,
  disabled,
  onChange,
  onRemove,
}: {
  group: GroupForm
  specOf: ReadonlyMap<number, Spec>
  /** In any group: a spec is in a template once. */
  used: ReadonlyArray<number>
  movable: boolean
  error?: string
  disabled: boolean
  onChange: (group: GroupForm) => void
  onRemove: () => void
}) {
  const name = group.name || t('nhóm chưa có tên')
  const setSpec = (id: number, change: { needed?: boolean; highlight?: boolean }) =>
    onChange({
      ...group,
      specs: group.specs.map((spec) => (spec.id === id ? { ...spec, ...change } : spec)),
    })
  return (
    <Card className="grid grid-cols-[minmax(0,1fr)] gap-4 p-card">
      <div className="flex items-end gap-2">
        {movable && <Grip label={t('Kéo {name}', { name })} className="pointer-fine:mb-0.5" />}
        <TextField
          label={t('Tên nhóm')}
          placeholder={t('Chất liệu & Kiểu dáng')}
          autoComplete="off"
          className="min-w-0 flex-1"
          error={error}
          value={group.name}
          onChange={(event) => onChange({ ...group, name: event.target.value })}
        />
        {!disabled && (
          <Button variant="ghost" aria-label={t('Bỏ {name}', { name })} onClick={onRemove}>
            <CloseIcon />
          </Button>
        )}
      </div>
      {group.specs.length > 0 && (
        <Sortable
          label={t('Thứ tự trong {name}', { name })}
          items={group.specs}
          itemKey={({ id }) => String(id)}
          itemLabel={({ id }) => specOf.get(id)?.name ?? ''}
          onReorder={(specs) => onChange({ ...group, specs })}
          disabled={disabled || group.specs.length < 2}
          className="divide-y divide-divider border-y border-divider"
          itemClassName="flex flex-wrap items-center gap-x-4 gap-y-1 bg-surface py-2"
        >
          {({ id, needed, highlight }) => {
            const spec = specOf.get(id)
            if (!spec) return null
            return (
              <>
                <span className="flex min-w-48 flex-1 items-center gap-2">
                  {!disabled && group.specs.length > 1 && (
                    <Grip label={t('Kéo {name}', { name: spec.name })} />
                  )}
                  <span className="min-w-0">
                    <span className="block text-sm font-medium break-words">{spec.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {spec.unit
                        ? `${specTypeLabels[spec.type]} (${spec.unit})`
                        : specTypeLabels[spec.type]}
                    </span>
                  </span>
                </span>
                <span
                  role="group"
                  aria-label={spec.name}
                  className="flex flex-1 items-center justify-end gap-4"
                >
                  <CheckboxField
                    label={t('Cần điền')}
                    checked={needed}
                    onCheckedChange={(next) => setSpec(id, { needed: next })}
                    disabled={disabled}
                  />
                  <CheckboxField
                    label={t('Nổi bật')}
                    checked={highlight}
                    onCheckedChange={(next) => setSpec(id, { highlight: next })}
                    disabled={disabled}
                  />
                  {!disabled && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('Bỏ {name}', { name: spec.name })}
                      onClick={() =>
                        onChange({ ...group, specs: group.specs.filter((one) => one.id !== id) })
                      }
                    >
                      <CloseIcon />
                    </Button>
                  )}
                </span>
              </>
            )
          }}
        </Sortable>
      )}
      {!disabled && (
        <SpecPicker
          label={t('Thêm thông số')}
          exclude={used}
          onPick={({ id }) =>
            onChange({ ...group, specs: [...group.specs, { id, needed: false, highlight: false }] })
          }
        />
      )}
    </Card>
  )
}
