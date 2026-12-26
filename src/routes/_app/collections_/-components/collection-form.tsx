import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Controller, useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import {
  ChoiceField,
  FormSelectField,
  TextField,
  recordOptions,
} from '../../../../components/form-fields'
import { ArrowDownIcon, ArrowUpIcon, CloseIcon, PlusIcon } from '../../../../components/icons'
import { FormFooter, FormSection } from '../../../../components/record'
import { PickedList, SearchPicker } from '../../../../components/search-picker'
import { Badge } from '../../../../components/ui'
import { Grip, Sortable } from '../../../../components/sortable'
import { useCanEdit } from '../../../../lib/auth/auth'
import { formatCount } from '../../../../lib/format'
import { useZodForm } from '../../../../lib/use-zod-form'
import { allCategoriesQuery } from '../../../../features/categories/api'
import { productSearch } from '../../../../features/products/api'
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
  const canEdit = useCanEdit()
  const {
    register,
    control,
    submit,
    setValue,
    formState: { errors, isDirty, dirtyFields },
  } = useZodForm({
    schema: collectionFormSchema,
    values,
    serverError: error,
    onSubmit: (output, changes, reset) =>
      onSubmit(toCollectionInput(output), toCollectionInput(changes), reset),
  })
  const conditions = useFieldArray({ control, name: 'conditions' })
  const watched = useWatch({ control, name: 'conditions' })

  return (
    <form onSubmit={submit} noValidate>
      <fieldset
        disabled={saving || !canEdit}
        className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
      >
        <div className="min-w-0 space-y-6">
          <FormSection title="Bộ sưu tập">
            <TextField
              label="Tên"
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
              label="Đường dẫn"
              autoComplete="off"
              hint="Phần cuối trong địa chỉ web của bộ sưu tập."
              error={errors.handle?.message}
              {...register('handle')}
            />
          </FormSection>

          <FormSection
            title="Điều kiện"
            description="Sản phẩm thỏa điều kiện được tự động thêm vào, kể cả sản phẩm mới."
          >
            {conditions.fields.length > 1 && (
              <Controller
                control={control}
                name="matchType"
                render={({ field: { onChange, ...field } }) => (
                  <ChoiceField
                    label="Sản phẩm thuộc bộ sưu tập này khi"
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
                        label="Thuộc tính"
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
                      label="Tên"
                      placeholder="material"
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
                        label="So sánh"
                        options={relationsOf[field]}
                        labels={relationLabels}
                        onValueChange={onChange}
                        {...props}
                        value={relationsOf[field].find((relation) => relation === props.value)}
                      />
                    )}
                  />
                  {field === 'category' ? (
                    <FormSelectField
                      key="category"
                      label="Giá trị"
                      className="min-w-32 flex-1"
                      control={control}
                      name={`conditions.${index}.value`}
                      options={[{ value: '', label: 'Chọn' }, ...recordOptions(categories.items)]}
                      error={rowErrors?.value && 'Chọn một danh mục.'}
                    />
                  ) : (
                    <TextField
                      key="text"
                      label="Giá trị"
                      autoComplete="off"
                      className="min-w-32 flex-1"
                      error={rowErrors?.value?.message}
                      {...register(`conditions.${index}.value`)}
                    />
                  )}
                  <Button
                    variant="ghost"
                    className="mt-5"
                    aria-label="Bỏ điều kiện này"
                    onClick={() => conditions.remove(index)}
                  >
                    <CloseIcon />
                  </Button>
                </div>
              )
            })}
            <Button
              size="sm"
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
              Thêm điều kiện
            </Button>
          </FormSection>

          <FormSection title="Chọn thủ công">
            <Controller
              control={control}
              name="included"
              render={({ field }) => (
                <ProductPicker
                  label="Luôn thêm vào"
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
                  label="Không bao giờ thêm"
                  value={field.value}
                  onValueChange={field.onChange}
                />
              )}
            />
          </FormSection>
        </div>

        {collection && (
          <FormSection title={`Sản phẩm (${formatCount(collection.total)})`}>
            {(dirtyFields.conditions ??
              dirtyFields.included ??
              dirtyFields.excluded ??
              dirtyFields.matchType) && (
              <p className="text-sm text-gray-600 dark:text-gray-400">Cập nhật khi bạn lưu.</p>
            )}
            {collection.total === 0 && (
              <p className="text-sm text-gray-600 dark:text-gray-400">Chưa có sản phẩm nào.</p>
            )}
            <Controller
              control={control}
              name="products"
              render={({ field }) => (
                <ProductOrder value={field.value} onValueChange={field.onChange} />
              )}
            />
            {collection.total > collection.products.length && (
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Chỉ liệt kê {formatCount(collection.products.length)} sản phẩm đầu tiên.
              </p>
            )}
          </FormSection>
        )}
      </fieldset>
      <FormFooter dirty={isDirty} saving={saving} error={error} submitLabel={submitLabel} />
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
  const canEdit = useCanEdit()
  const move = (from: number, to: number) => {
    const next = [...value]
    next.splice(to, 0, ...next.splice(from, 1))
    onValueChange(next)
  }
  return (
    <Sortable
      label="Thứ tự sản phẩm"
      items={value}
      itemKey={({ id }) => String(id)}
      itemLabel={({ title }) => title}
      onReorder={onValueChange}
      disabled={!canEdit}
      className="grid gap-1 text-sm"
      itemClassName="flex items-center gap-2 rounded-md bg-(--ui-background)"
    >
      {(product, index) => (
        <>
          {canEdit && value.length > 1 && <Grip label={`Kéo ${product.title}`} />}
          <Link
            to="/products/$productId"
            params={{ productId: product.id }}
            className="min-w-0 flex-1 truncate hover:underline"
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
                aria-label={`Đưa ${product.title} lên`}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                <ArrowUpIcon />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Đưa ${product.title} xuống`}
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

function ProductPicker({
  label,
  value,
  onValueChange,
}: {
  label: string
  value: Array<ProductRef>
  onValueChange: (value: Array<ProductRef>) => void
}) {
  return (
    <div className="grid gap-2">
      <SearchPicker
        label={label}
        placeholder="Tìm sản phẩm"
        query={productSearch}
        items={(page) => page.items}
        option={({ id, title }) => ({ key: String(id), label: title })}
        exclude={value.map(({ id }) => String(id))}
        onPick={({ id, title, status }) => onValueChange([...value, { id, title, status }])}
      />
      <PickedList
        items={value}
        option={({ id, title }) => ({ key: String(id), label: title })}
        onRemove={(product) => onValueChange(value.filter(({ id }) => id !== product.id))}
      />
    </div>
  )
}
