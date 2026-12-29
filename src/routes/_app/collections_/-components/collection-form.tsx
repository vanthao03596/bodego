import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Controller, useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { ChoiceField, FormChoiceField, TextField } from '../../../../components/form-fields'
import { ArrowDownIcon, ArrowUpIcon, CloseIcon, PlusIcon } from '../../../../components/icons'
import { FormNumberField } from '../../../../components/number-input'
import { FormFooter, FormSection } from '../../../../components/record'
import { FormRecordPicker } from '../../../../components/record-picker'
import { Badge } from '../../../../components/ui'
import { Grip, Sortable } from '../../../../components/sortable'
import { useCan } from '../../../../lib/auth/auth'
import { counted } from '../../../../lib/format'
import { useZodForm } from '../../../../lib/use-zod-form'
import type { RecordFormProps } from '../../../../lib/use-zod-form'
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
import { m } from '../../../../lib/text'

export function CollectionForm({
  values,
  record: collection,
  submitLabel,
  saving,
  error,
  onSubmit,
}: RecordFormProps<Values, CollectionInput, Collection>) {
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
          <FormSection title={m.collection()}>
            <TextField
              label={m.name()}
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
              label={m.address_on_website()}
              autoComplete="off"
              hint={m.collections_last_part_of_collections_web()}
              error={errors.handle?.message}
              {...register('handle')}
            />
          </FormSection>

          <FormSection
            title={m.conditions()}
            description={m.collections_products_that_match_conditions()}
          >
            {conditions.fields.length > 1 && (
              <FormChoiceField
                label={m.collections_product_belongs_to_this_collection()}
                options={matchTypes}
                labels={matchTypeLabels}
                control={control}
                name="matchType"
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
                        label={m.collections_property()}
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
                      label={m.name()}
                      placeholder={m.material()}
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
                        label={m.collections_compare()}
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
                      label={m.value()}
                      className="min-w-32 flex-1"
                      control={control}
                      name={`conditions.${index}.value`}
                      emptyLabel={m.choose()}
                      options={categories.items}
                      create={createCategory}
                      error={rowErrors?.value && m.collections_choose_category()}
                    />
                  ) : field === 'price' ? (
                    <FormNumberField
                      key="price"
                      label={m.value()}
                      className="min-w-32 flex-1"
                      kind="money"
                      control={control}
                      name={`conditions.${index}.value`}
                    />
                  ) : (
                    <TextField
                      key="text"
                      label={m.value()}
                      autoComplete="off"
                      className="min-w-32 flex-1"
                      error={rowErrors?.value?.message}
                      {...register(`conditions.${index}.value`)}
                    />
                  )}
                  <Button
                    variant="ghost"
                    className="mt-label"
                    aria-label={m.collections_remove_this_condition()}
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
              {m.collections_add_condition()}
            </Button>
          </FormSection>

          <FormSection title={m.collections_by_hand()}>
            <Controller
              control={control}
              name="included"
              render={({ field }) => (
                <ProductPicker
                  label={m.collections_always_add()}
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
                  label={m.collections_never_add()}
                  value={field.value}
                  onValueChange={field.onChange}
                />
              )}
            />
          </FormSection>
        </div>

        {collection && (
          <FormSection title={m.collections_products({ count: counted(collection.total) })}>
            {(dirtyFields.conditions ??
              dirtyFields.included ??
              dirtyFields.excluded ??
              dirtyFields.matchType) && (
              <p className="text-sm text-muted-foreground">
                {m.collections_updated_when_you_save()}
              </p>
            )}
            {collection.total === 0 && (
              <p className="text-sm text-muted-foreground">{m.collections_no_products_yet()}</p>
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
                {m.collections_only_first_products_are_listed({
                  count: counted(collection.products.length),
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
      label={m.collections_order_of_products()}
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
          {canEdit && value.length > 1 && <Grip label={m.drag_name({ name: product.title })} />}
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
                aria-label={m.collections_move_up({ name: product.title })}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                <ArrowUpIcon />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={m.collections_move_down({ name: product.title })}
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
