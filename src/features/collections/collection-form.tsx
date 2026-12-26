import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Controller, useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../components/button'
import { ChoiceField, SelectField, TextField } from '../../components/form-fields'
import { ArrowDownIcon, ArrowUpIcon, CloseIcon, PlusIcon } from '../../components/icons'
import { FormFooter, FormSection } from '../../components/record'
import { PickedList, SearchPicker } from '../../components/search-picker'
import { Badge } from '../../components/ui'
import { useCanEdit } from '../../lib/auth/auth'
import { formatCount } from '../../lib/format'
import { useZodForm } from '../../lib/use-zod-form'
import { allCategoriesQuery } from '../categories/api'
import { productSearch } from '../products/api'
import { productStatusLabels, productStatusTones, toHandle } from '../products/model'
import {
  collectionFormSchema,
  conditionFieldLabels,
  conditionFields,
  matchTypeLabels,
  matchTypes,
  relationLabels,
  relationsOf,
  toCollectionInput,
} from './model'
import type { Collection, CollectionForm as Values, CollectionInput, ProductRef } from './model'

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
          <FormSection title="Collection">
            <TextField
              label="Title"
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
              label="Handle"
              autoComplete="off"
              hint="The last part of the collection's web address."
              error={errors.handle?.message}
              {...register('handle')}
            />
          </FormSection>

          <FormSection
            title="Conditions"
            description="Products that match are added by themselves, also new ones."
          >
            {conditions.fields.length > 1 && (
              <Controller
                control={control}
                name="matchType"
                render={({ field: { onChange, ...field } }) => (
                  <ChoiceField
                    label="A product belongs here when"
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
                        label="Field"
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
                      label="Name"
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
                        label="Comparison"
                        options={relationsOf[field]}
                        labels={relationLabels}
                        onValueChange={onChange}
                        {...props}
                        value={relationsOf[field].find((relation) => relation === props.value)}
                      />
                    )}
                  />
                  {field === 'category' ? (
                    <SelectField
                      key="category"
                      label="Value"
                      className="min-w-32 flex-1"
                      error={rowErrors?.value && 'Choose a category.'}
                      {...register(`conditions.${index}.value`)}
                    >
                      <option value="">Choose</option>
                      {categories.items.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </SelectField>
                  ) : (
                    <TextField
                      key="text"
                      label="Value"
                      autoComplete="off"
                      className="min-w-32 flex-1"
                      error={rowErrors?.value?.message}
                      {...register(`conditions.${index}.value`)}
                    />
                  )}
                  <Button
                    variant="ghost"
                    className="mt-5"
                    aria-label="Remove this condition"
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
              Add condition
            </Button>
          </FormSection>

          <FormSection title="Chosen by hand">
            <Controller
              control={control}
              name="included"
              render={({ field }) => (
                <ProductPicker
                  label="Always include"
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
                  label="Never include"
                  value={field.value}
                  onValueChange={field.onChange}
                />
              )}
            />
          </FormSection>
        </div>

        {collection && (
          <FormSection title={`Products (${formatCount(collection.total)})`}>
            {(dirtyFields.conditions ??
              dirtyFields.included ??
              dirtyFields.excluded ??
              dirtyFields.matchType) && (
              <p className="text-sm text-gray-600 dark:text-gray-400">Updates when you save.</p>
            )}
            {collection.total === 0 && (
              <p className="text-sm text-gray-600 dark:text-gray-400">No products yet.</p>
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
                The first {formatCount(collection.products.length)} are listed.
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
    <ol className="grid gap-1 text-sm">
      {value.map((product, index) => (
        <li key={product.id} className="flex items-center gap-2">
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
                aria-label={`Move ${product.title} up`}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                <ArrowUpIcon />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Move ${product.title} down`}
                disabled={index === value.length - 1}
                onClick={() => move(index, index + 1)}
              >
                <ArrowDownIcon />
              </Button>
            </span>
          )}
        </li>
      ))}
    </ol>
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
        placeholder="Find a product"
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
