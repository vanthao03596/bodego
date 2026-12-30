import { useSuspenseQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Controller, useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { ErrorText, FormChoiceField, TextField } from '../../../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../../../components/icons'
import { FormFooter, FormSection } from '../../../../components/record'
import { RecordPicker } from '../../../../components/record-picker'
import { toast } from '../../../../components/toaster'
import { RichTextField } from '../../../../features/media/rich-text-field'
import { useCan } from '../../../../lib/auth/auth'
import { useZodForm } from '../../../../lib/use-zod-form'
import type { RecordFormProps } from '../../../../lib/use-zod-form'
import { allCategoriesQuery } from '../../../../features/categories/api'
import { createCategory } from '../../../../features/categories/category-dialog'
import { allChannelsQuery } from '../../../../features/channels/api'
import { ChannelField } from './channel-field'
import { CustomerPreview } from './customer-preview'
import { ImageField, withImages } from './image-field'
import type { RemovedImage } from './image-field'
import {
  productFormSchema,
  productStatusLabels,
  productStatuses,
  toHandle,
} from '../../../../features/products/model'
import type {
  Product,
  ProductForm as Values,
  ProductInput,
} from '../../../../features/products/model'
import { MAX_VARIANTS, removeOption } from '../../../../features/products/variants'
import type { OptionState } from '../../../../features/products/variants'
import { OptionEditor } from './option-editor'
import { SpecFields, SpecGroupTitle } from './spec-fields'
import { SingleVariant } from './single-variant'
import type { VariantChanges } from './variant-details-dialog'
import { RemovedVariants, ResumedTracking, VariantTable } from './variant-table'
import { m } from '../../../../lib/text'

export function ProductForm({
  values,
  record: product,
  submitLabel,
  saving,
  error,
  onSubmit,
}: RecordFormProps<Values, ProductInput, Product>) {
  const { data: channels } = useSuspenseQuery(allChannelsQuery)
  const { data: categories } = useSuspenseQuery(allCategoriesQuery)
  const canEdit = useCan('products.edit')
  // Counted: the images and the choice of a variant's image can both be uploading.
  const [uploading, setUploading] = useState(0)
  const onUploading = (now: boolean) => setUploading((count) => count + (now ? 1 : -1))
  const [removedImages, setRemovedImages] = useState<ReadonlyArray<RemovedImage>>([])
  const [removed, setRemoved] = useState<OptionState['removed']>([])
  const forgetRemoved = () => {
    setRemoved([])
    setRemovedImages([])
  }
  const {
    register,
    control,
    submit,
    discard,
    setValue,
    getValues,
    formState: { errors, isDirty, dirtyFields },
  } = useZodForm({
    schema: productFormSchema,
    values,
    record: product,
    serverError: error,
    onSubmit: (output, changes, reset, opened) => {
      const kept = new Set(output.images.map(({ id }) => id))
      output = {
        ...output,
        // Without options the product's images are the variant's. The API refuses removed ones.
        variants: output.variants.map((variant) => ({
          ...variant,
          imageIds: output.options.length > 0 ? variant.imageIds.filter((id) => kept.has(id)) : [],
        })),
      }
      // They describe each other, so the API takes both or neither.
      if ('options' in changes || 'variants' in changes) {
        changes = { ...changes, options: output.options, variants: output.variants }
      }
      onSubmit(
        output,
        changes,
        (saved) => {
          reset(saved)
          forgetRemoved()
        },
        opened,
      )
    },
  })
  const attributes = useFieldArray({ control, name: 'attributes' })
  const variants = useFieldArray({ control, name: 'variants', keyName: 'key' })
  const options = useWatch({ control, name: 'options' })
  const images = useWatch({ control, name: 'images' })
  const categoryId = useWatch({ control, name: 'categoryId' })

  const change = (next: (state: OptionState) => OptionState) => {
    const before = { options: getValues('options'), variants: getValues('variants'), removed }
    const state = next(before)
    if (state.variants.length > Math.max(MAX_VARIANTS, before.variants.length)) {
      toast.error(m.products_can_have_up_to_variants({ max: MAX_VARIANTS }))
      return
    }
    setValue('options', state.options, { shouldDirty: true })
    if (state.variants !== before.variants) variants.replace(state.variants)
    setRemoved(state.removed)
  }

  /** How many of the saved variants go when this option does. */
  const lossOf = (index: number) => {
    const state = { options, variants: getValues('variants'), removed }
    const left = new Set(removeOption(state, index).variants.map(({ id }) => id))
    return state.variants.filter(({ id }) => id !== 0 && !left.has(id)).length
  }

  const fill = (indexes: ReadonlyArray<number>, changes: VariantChanges) => {
    for (const index of indexes) {
      for (const [field, value] of Object.entries(changes)) {
        setValue(`variants.${index}.${field as keyof VariantChanges}`, value, {
          shouldDirty: true,
          shouldValidate: errors.variants !== undefined,
        })
      }
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={saving || !canEdit} className="min-w-0 space-y-page">
        <div className="grid items-start gap-page lg:grid-cols-aside">
          <FormSection title={m.product()}>
            <TextField
              label={m.name()}
              autoComplete="off"
              error={errors.title?.message}
              {...register('title', {
                onChange: (event: { target: { value: string } }) => {
                  // Follows the title until someone edits it, and never on a saved
                  // product, whose address may be linked to already.
                  if (product || dirtyFields.handle) return
                  setValue('handle', toHandle(event.target.value))
                },
              })}
            />
            <TextField
              label={m.address_on_website()}
              autoComplete="off"
              hint={m.products_last_part_of_products_web()}
              error={errors.handle?.message}
              {...register('handle')}
            />
            <Controller
              control={control}
              name="description"
              render={({ field, fieldState }) => (
                <RichTextField
                  label={m.description()}
                  value={field.value}
                  onValueChange={field.onChange}
                  onBlur={field.onBlur}
                  disabled={saving || !canEdit}
                  error={fieldState.error?.message}
                />
              )}
            />
          </FormSection>
          <FormSection title={m.products_visibility()}>
            <FormChoiceField
              label={m.status()}
              options={productStatuses}
              labels={productStatusLabels}
              hint={m.products_only_active_products()}
              control={control}
              name="status"
            />
            <Controller
              control={control}
              name="categoryId"
              render={({ field: { onChange, ...field } }) => (
                <RecordPicker
                  label={m.category()}
                  emptyLabel={m.none()}
                  options={categories.items}
                  create={createCategory}
                  onValueChange={onChange}
                  {...field}
                />
              )}
            />
            <Controller
              control={control}
              name="channels"
              render={({ field }) => (
                <ChannelField
                  channels={channels.items}
                  value={field.value}
                  onValueChange={field.onChange}
                  errors={errors.channels}
                  ref={field.ref}
                />
              )}
            />
          </FormSection>
        </div>

        <FormSection title={m.products_images()} description={m.products_first_image_is_main()}>
          <Controller
            control={control}
            name="images"
            render={({ field, fieldState }) => (
              <ImageField
                value={field.value}
                // From the form, not from this render: uploads finish later.
                onValueChange={(next) => field.onChange(next(getValues('images')))}
                removed={removedImages}
                onRemovedChange={setRemovedImages}
                lostBy={(id) =>
                  options.length === 0
                    ? 0
                    : getValues('variants').filter(
                        ({ imageIds }) =>
                          imageIds.includes(id) &&
                          !field.value.some((image) => imageIds.includes(image.id)),
                      ).length
                }
                onUploading={onUploading}
                disabled={saving || !canEdit}
                error={fieldState.error?.message}
              />
            )}
          />
        </FormSection>

        <FormSection title={m.options()} description={m.products_what_customers_choose_such()}>
          <ErrorText>{errors.options?.message ?? errors.options?.root?.message}</ErrorText>
          <div
            className={
              options.length > 0
                ? 'grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]'
                : undefined
            }
          >
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
              <OptionEditor
                options={options}
                variantCount={variants.fields.length}
                lossOf={lossOf}
                errorOf={(index) =>
                  errors.options?.[index]?.name?.message ??
                  (options.findIndex(({ name }) => name === options[index].name) < index
                    ? m.products_theres_already_option()
                    : undefined)
                }
                change={change}
                disabled={saving || !canEdit}
              />
            </div>
            {options.length > 0 && (
              <CustomerPreview control={control} options={options} images={images} />
            )}
          </div>
        </FormSection>

        <FormSection
          title={options.length === 0 ? m.products_prices_and_stock() : m.variants()}
          description={
            options.length > 0 && canEdit && m.products_select_several_variants_to_edit()
          }
        >
          {errors.variants && (
            <p role="alert" className="text-sm text-danger">
              {errors.variants.root?.message ??
                errors.variants.message ??
                m.products_check_boxes_marked_in_red()}
            </p>
          )}
          {options.length === 0 && variants.fields.length === 1 ? (
            <SingleVariant
              key={variants.fields[0].key}
              control={control}
              register={register}
              errors={errors.variants}
              saved={product?.variants.find(({ id }) => id === variants.fields[0].id)}
            />
          ) : (
            <VariantTable
              control={control}
              register={register}
              errors={errors.variants}
              options={options}
              fields={variants.fields}
              getVariants={() => getValues('variants')}
              product={product}
              canEdit={canEdit}
              change={change}
              onFill={fill}
              images={images}
              getImages={() => getValues('images')}
              onImage={(image) =>
                setValue('images', withImages(getValues('images'), [image]), { shouldDirty: true })
              }
              onUploading={onUploading}
            />
          )}
          {product && <ResumedTracking control={control} product={product} />}
          <RemovedVariants
            options={options}
            fields={variants.fields}
            product={product}
            canEdit={canEdit}
            change={change}
          />
        </FormSection>

        <FormSection title={m.specs()} description={m.products_customers_see_these_in_table()}>
          <Controller
            control={control}
            name="specs"
            render={({ field }) => (
              <SpecFields
                category={categories.items.find(({ id }) => id === categoryId)}
                value={field.value}
                onChange={(update) => field.onChange(update(getValues('specs')))}
                errorOf={(index) =>
                  errors.specs?.[index]?.text?.message ?? errors.specs?.[index]?.number?.message
                }
                disabled={saving || !canEdit}
              />
            )}
          />
          <ErrorText>{errors.specs?.message}</ErrorText>
          {attributes.fields.length > 0 && (
            <div role="group" aria-label={m.its_own_specs()} className="grid gap-3">
              <SpecGroupTitle
                title={m.its_own_specs()}
                description={m.products_only_this_product_has_them()}
              />
              {attributes.fields.map((field, index) => (
                <div key={field.id} className="flex items-end gap-3">
                  <TextField
                    label={m.name()}
                    autoComplete="off"
                    className="min-w-0 flex-1"
                    {...register(`attributes.${index}.name`)}
                  />
                  <TextField
                    label={m.value()}
                    autoComplete="off"
                    className="min-w-0 flex-1"
                    {...register(`attributes.${index}.value`)}
                  />
                  <Button
                    variant="ghost"
                    aria-label={m.products_remove_this_spec()}
                    onClick={() => attributes.remove(index)}
                  >
                    <CloseIcon />
                  </Button>
                </div>
              ))}
            </div>
          )}
          <ErrorText>{errors.attributes?.message}</ErrorText>
          {canEdit && (
            <Button
              variant="ghost"
              className="flush-l justify-self-start"
              onClick={() => attributes.append({ name: '', value: '' })}
            >
              <PlusIcon />
              {m.products_add_spec_for_this_product()}
            </Button>
          )}
        </FormSection>
      </fieldset>
      <FormFooter
        needs="products.edit"
        dirty={isDirty}
        saving={saving}
        waiting={uploading > 0 && m.products_images_are_still_uploading()}
        error={error}
        submitLabel={submitLabel}
        onDiscard={() => {
          discard()
          forgetRemoved()
        }}
      />
    </form>
  )
}
