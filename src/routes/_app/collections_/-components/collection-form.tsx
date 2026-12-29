import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Controller, useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { ChoiceField, TextField } from '../../../../components/form-fields'
import { ArrowDownIcon, ArrowUpIcon, CloseIcon, PlusIcon } from '../../../../components/icons'
import { FormNumberField } from '../../../../components/number-input'
import { FormFooter, FormSection } from '../../../../components/record'
import { FormRecordPicker } from '../../../../components/record-picker'
import { Badge } from '../../../../components/ui'
import { Grip, Sortable } from '../../../../components/sortable'
import { useCan } from '../../../../lib/auth/auth'
import { formatCount } from '../../../../lib/format'
import { useZodForm } from '../../../../lib/use-zod-form'
import { allCategoriesQuery } from '../../../../features/categories/api'
import { createCategory } from '../../../../features/categories/category-dialog'
import { ProductPicker } from '../../../../features/collections/product-picker'
import {
  productStatusLabels,
  productStatusTones,
  toHandle,
} from '../../../../features/products/model'
import {
  collectionFormSchema,
  conditionFieldLabels,
  conditionFields,
  matchTypeLabels,
  matchTypes,
  relationLabels,
  relationsOf,
  toCollectionInput,
} from '../../../../features/collections/model'
import type {
  Collection,
  CollectionForm as Values,
  CollectionInput,
  ProductRef,
} from '../../../../features/collections/model'
import { t } from '../../../../lib/text'

interface CollectionFormProps {
  values: Values
  /** The collection being edited, to show which products it has now. */
  collection?: Collection
  submitLabel: string
  saving: boolean
  error: Error | null
  onSubmit: (
    values: CollectionInput,
    changes: Partial<CollectionInput>,
    reset: (saved: Values) => void,
    opened: Collection | undefined,
  ) => void
}

export function CollectionForm({
  values,
  collection,
  submitLabel,
  saving,
  error,
  onSubmit,
}: CollectionFormProps) {
  const { data: categories } = useSuspenseQuery(allCategoriesQuery)
  const canEdit = useCan('products.edit')
  const {
    register,
    control,
    submit,
    discard,
    setValue,
    formState: { errors, isDirty, dirtyFields },
  } = useZodForm({
    schema: collectionFormSchema,
    values,
    record: collection,
    serverError: error,
    onSubmit: (output, changes, reset, opened) =>
      onSubmit(toCollectionInput(output), toCollectionInput(changes), reset, opened),
  })
  const conditions = useFieldArray({ control, name: 'conditions' })
  const watched = useWatch({ control, name: 'conditions' })

  return (
    <form onSubmit={submit} noValidate>
      <fieldset
        disabled={saving || !canEdit}
        className="grid min-w-0 items-start gap-page lg:grid-cols-aside"
      >
        <div className="min-w-0 space-y-page">
          <FormSection title={t('Bộ sưu tập // one')}>
            <TextField
              label={t('Tên')}
              autoComplete="off"
              error={errors.title?.message}
              {...register('title', {
                onChange: (event: { target: { value: string } }) => {
                  if (collection || dirtyFields.handle) return
                  setValue('handle', toHandle(event.target.value))
                },
              })}
            />
            <TextField
              label={t('Đường dẫn')}
              autoComplete="off"
              hint={t('Phần cuối trong địa chỉ web của bộ sưu tập.')}
              error={errors.handle?.message}
              {...register('handle')}
            />
          </FormSection>

          <FormSection
            title={t('Điều kiện')}
            description={t('Sản phẩm thỏa điều kiện được tự động thêm vào, kể cả sản phẩm mới.')}
          >
            {conditions.fields.length > 1 && (
              <Controller
                control={control}
                name="matchType"
                render={({ field: { onChange, ...field } }) => (
                  <ChoiceField
                    label={t('Sản phẩm thuộc bộ sưu tập này khi')}
                    options={matchTypes}
                    labels={matchTypeLabels}
                    onValueChange={onChange}
                    {...field}
                  />
                )}
              />
            )}
            {conditions.fields.map((row, index) => {
              const field = watched[index]?.field ?? row.field
              const rowErrors = errors.conditions?.[index]
              return (
                <div key={row.id} className="flex flex-wrap items-start gap-3">
                  <Controller
                    control={control}
                    name={`conditions.${index}.field`}
                    render={({ field: { onChange, ...props } }) => (
                      <ChoiceField
                        label={t('Thuộc tính')}
                        options={conditionFields}
                        labels={conditionFieldLabels}
                        onValueChange={(next) => {
                          onChange(next)
                          // The old comparison may not exist for this field.
                          if (next) setValue(`conditions.${index}.relation`, relationsOf[next][0])
                          // Nor does a value that was typed mean a category, or the other way round.
                          if (next === 'category' || field === 'category') {
                            setValue(`conditions.${index}.value`, '')
                          }
                        }}
                        {...props}
                      />
                    )}
                  />
                  {field === 'attribute' && (
                    <TextField
                      label={t('Tên')}
                      placeholder={t('Chất liệu')}
                      autoComplete="off"
                      className="w-32"
                      error={rowErrors?.attributeKey?.message}
                      {...register(`conditions.${index}.attributeKey`)}
                    />
                  )}
                  <Controller
                    control={control}
                    name={`conditions.${index}.relation`}
                    render={({ field: { onChange, ...props } }) => (
                      <ChoiceField
                        label={t('So sánh // a condition')}
                        options={relationsOf[field]}
                        labels={relationLabels}
                        onValueChange={onChange}
                        {...props}
                        value={relationsOf[field].find((relation) => relation === props.value)}
                      />
                    )}
                  />
                  {field === 'category' ? (
                    <FormRecordPicker
                      key="category"
                      label={t('Giá trị')}
                      className="min-w-32 flex-1"
                      control={control}
                      name={`conditions.${index}.value`}
                      emptyLabel={t('Chọn')}
                      options={categories.items}
                      create={createCategory}
                      error={rowErrors?.value && t('Chọn một danh mục.')}
                    />
                  ) : field === 'price' ? (
                    <FormNumberField
                      key="price"
                      label={t('Giá trị')}
                      className="min-w-32 flex-1"
                      kind="money"
                      control={control}
                      name={`conditions.${index}.value`}
                      error={rowErrors?.value?.message}
                    />
                  ) : (
                    <TextField
                      key="text"
                      label={t('Giá trị')}
                      autoComplete="off"
                      className="min-w-32 flex-1"
                      error={rowErrors?.value?.message}
                      {...register(`conditions.${index}.value`)}
                    />
                  )}
                  <Button
                    variant="ghost"
                    className="mt-label"
                    aria-label={t('Bỏ điều kiện này')}
                    onClick={() => conditions.remove(index)}
                  >
                    <CloseIcon />
                  </Button>
                </div>
              )
            })}
            <Button
              className="justify-self-start"
              onClick={() =>
                conditions.append({
                  field: 'title',
                  attributeKey: '',
                  relation: 'contains',
                  value: '',
                })
              }
            >
              <PlusIcon />
              {t('Thêm điều kiện')}
            </Button>
          </FormSection>

          <FormSection title={t('Chọn thủ công')}>
            <Controller
              control={control}
              name="included"
              render={({ field }) => (
                <ProductPicker
                  label={t('Luôn thêm vào')}
                  value={field.value}
                  onValueChange={field.onChange}
                />
              )}
            />
            <Controller
              control={control}
              name="excluded"
              render={({ field }) => (
                <ProductPicker
                  label={t('Không bao giờ thêm')}
                  value={field.value}
                  onValueChange={field.onChange}
                />
              )}
            />
          </FormSection>
        </div>

        {collection && (
          <FormSection title={t('Sản phẩm ({count})', { count: formatCount(collection.total) })}>
            {(dirtyFields.conditions ??
              dirtyFields.included ??
              dirtyFields.excluded ??
              dirtyFields.matchType) && (
              <p className="text-sm text-muted-foreground">{t('Cập nhật khi bạn lưu.')}</p>
            )}
            {collection.total === 0 && (
              <p className="text-sm text-muted-foreground">{t('Chưa có sản phẩm nào.')}</p>
            )}
            <Controller
              control={control}
              name="products"
              render={({ field }) => (
                <ProductOrder value={field.value} onValueChange={field.onChange} />
              )}
            />
            {collection.total > collection.products.length && (
              <p className="text-sm text-muted-foreground">
                {t('Chỉ liệt kê {count} sản phẩm đầu tiên.', {
                  count: formatCount(collection.products.length),
                })}
              </p>
            )}
          </FormSection>
        )}
      </fieldset>
      <FormFooter
        needs="products.edit"
        dirty={isDirty}
        saving={saving}
        error={error}
        submitLabel={submitLabel}
        onDiscard={discard}
      />
    </form>
  )
}

/** The products in the order the shop shows them. */
function ProductOrder({
  value,
  onValueChange,
}: {
  value: Array<ProductRef>
  onValueChange: (value: Array<ProductRef>) => void
}) {
  const canEdit = useCan('products.edit')
  const move = (from: number, to: number) => {
    const next = [...value]
    next.splice(to, 0, ...next.splice(from, 1))
    onValueChange(next)
  }
  return (
    <Sortable
      label={t('Thứ tự sản phẩm')}
      items={value}
      itemKey={({ id }) => String(id)}
      itemLabel={({ title }) => title}
      onReorder={onValueChange}
      disabled={!canEdit}
      className="grid grid-cols-[minmax(0,1fr)] gap-1 text-sm"
      itemClassName="flex items-center gap-2 rounded-md bg-surface"
    >
      {(product, index) => (
        <>
          {canEdit && value.length > 1 && <Grip label={t('Kéo {name}', { name: product.title })} />}
          <Link
            to="/products/$productId"
            params={{ productId: product.id }}
            className="line-clamp-2 min-w-0 flex-1 break-words hover:underline"
          >
            {product.title}
          </Link>
          {product.status !== 'active' && (
            <Badge tone={productStatusTones[product.status]}>
              {productStatusLabels[product.status]}
            </Badge>
          )}
          {canEdit && value.length > 1 && (
            <span className="flex">
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('Đưa {name} lên', { name: product.title })}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                <ArrowUpIcon />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('Đưa {name} xuống', { name: product.title })}
                disabled={index === value.length - 1}
                onClick={() => move(index, index + 1)}
              >
                <ArrowDownIcon />
              </Button>
            </span>
          )}
        </>
      )}
    </Sortable>
  )
}
