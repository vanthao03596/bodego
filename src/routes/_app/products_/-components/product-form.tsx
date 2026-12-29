import { useSuspenseQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Controller, useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { ChoiceField, TextField } from '../../../../components/form-fields'
import { CloseIcon, PlusIcon } from '../../../../components/icons'
import { FormFooter, FormSection } from '../../../../components/record'
import { RecordPicker } from '../../../../components/record-picker'
import { toast } from '../../../../components/toaster'
import { RichTextField } from '../../../../components/rich-text-field'
import { useCan } from '../../../../lib/auth/auth'
import { useZodForm } from '../../../../lib/use-zod-form'
import { allCategoriesQuery } from '../../../../features/categories/api'
import { createCategory } from '../../../../features/categories/category-dialog'
import { allChannelsQuery } from '../../../../features/channels/api'
import { ChannelField } from './channel-field'
import { CustomerPreview } from './customer-preview'
import { ImageField } from './image-field'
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
import { t } from '../../../../lib/text'

interface ProductFormProps {
  values: Values
  /** The product being edited: its stock is shown next to each variant. */
  product?: Product
  submitLabel: string
  saving: boolean
  error: Error | null
  onSubmit: (
    values: ProductInput,
    changes: Partial<ProductInput>,
    reset: (saved: Values) => void,
    opened: Product | undefined,
  ) => void
}

export function ProductForm({
  values,
  product,
  submitLabel,
  saving,
  error,
  onSubmit,
}: ProductFormProps) {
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
        variants: output.variants.map((variant) => {
          // Without options the product's images are the variant's. The API refuses removed ones.
          const has =
            output.options.length > 0 && variant.imageId !== null && kept.has(variant.imageId)
          return has ? variant : { ...variant, imageId: null }
        }),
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
      toast.error(t('Mỗi sản phẩm có tối đa {max} biến thể.', { max: MAX_VARIANTS }))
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
          <FormSection title={t('Sản phẩm // one')}>
            <TextField
              label={t('Tên')}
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
              label={t('Đường dẫn')}
              autoComplete="off"
              hint={t('Phần cuối trong địa chỉ web của sản phẩm.')}
              error={errors.handle?.message}
              {...register('handle')}
            />
            <Controller
              control={control}
              name="description"
              render={({ field, fieldState }) => (
                <RichTextField
                  label={t('Mô tả')}
                  value={field.value}
                  onValueChange={field.onChange}
                  onBlur={field.onBlur}
                  disabled={saving || !canEdit}
                  error={fieldState.error?.message}
                />
              )}
            />
          </FormSection>
          <FormSection title={t('Hiển thị')}>
            <Controller
              control={control}
              name="status"
              render={({ field: { onChange, ...field } }) => (
                <ChoiceField
                  label={t('Trạng thái')}
                  options={productStatuses}
                  labels={productStatusLabels}
                  hint={t('Chỉ bán được sản phẩm đang bán.')}
                  onValueChange={onChange}
                  {...field}
                />
              )}
            />
            <Controller
              control={control}
              name="categoryId"
              render={({ field: { onChange, ...field } }) => (
                <RecordPicker
                  label={t('Danh mục // one')}
                  emptyLabel={t('Không có')}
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

        <FormSection
          title={t('Hình ảnh')}
          description={t('Ảnh đầu tiên là ảnh chính, hiện trong danh sách.')}
        >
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
                usesOf={(id) =>
                  options.length === 0
                    ? 0
                    : getValues('variants').filter(({ imageId }) => imageId === id).length
                }
                onUploading={onUploading}
                disabled={saving || !canEdit}
                error={fieldState.error?.message}
              />
            )}
          />
        </FormSection>

        <FormSection
          title={t('Phân loại // of a product')}
          description={t(
            'Những gì khách chọn, như kích cỡ hoặc màu. Mỗi cách kết hợp là một biến thể.',
          )}
        >
          {(errors.options?.message ?? errors.options?.root?.message) && (
            <p role="alert" className="text-xs text-danger">
              {errors.options?.message ?? errors.options?.root?.message}
            </p>
          )}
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
                    ? t('Đã có phân loại tên này.')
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
          title={options.length === 0 ? t('Giá và tồn kho') : t('Biến thể')}
          description={
            options.length > 0 && canEdit && t('Chọn nhiều biến thể để sửa hoặc bỏ cùng lúc.')
          }
        >
          {errors.variants && (
            <p role="alert" className="text-sm text-danger">
              {errors.variants.root?.message ??
                errors.variants.message ??
                t('Kiểm tra lại các ô báo đỏ.')}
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
              onImage={(image) =>
                setValue('images', [...getValues('images'), image], { shouldDirty: true })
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

        <FormSection
          title={t('Thông số')}
          description={t(
            'Khách đọc trong bảng thông số trên trang sản phẩm. Bộ sưu tập cũng có thể chọn sản phẩm theo thông số.',
          )}
        >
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
          {errors.specs?.message && (
            <p role="alert" className="text-xs text-danger">
              {errors.specs.message}
            </p>
          )}
          {attributes.fields.length > 0 && (
            <div role="group" aria-label={t('Thông số riêng')} className="grid gap-3">
              <SpecGroupTitle title={t('Thông số riêng')} description={t('Chỉ sản phẩm này có.')} />
              {attributes.fields.map((field, index) => (
                <div key={field.id} className="flex items-end gap-3">
                  <TextField
                    label={t('Tên')}
                    autoComplete="off"
                    className="min-w-0 flex-1"
                    {...register(`attributes.${index}.name`)}
                  />
                  <TextField
                    label={t('Giá trị')}
                    autoComplete="off"
                    className="min-w-0 flex-1"
                    {...register(`attributes.${index}.value`)}
                  />
                  <Button
                    variant="ghost"
                    aria-label={t('Bỏ thông số riêng này')}
                    onClick={() => attributes.remove(index)}
                  >
                    <CloseIcon />
                  </Button>
                </div>
              ))}
            </div>
          )}
          {errors.attributes?.message && (
            <p role="alert" className="text-xs text-danger">
              {errors.attributes.message}
            </p>
          )}
          {canEdit && (
            <Button
              variant="ghost"
              className="flush-l justify-self-start"
              onClick={() => attributes.append({ name: '', value: '' })}
            >
              <PlusIcon />
              {t('Thêm thông số riêng cho sản phẩm này')}
            </Button>
          )}
        </FormSection>
      </fieldset>
      <FormFooter
        needs="products.edit"
        dirty={isDirty}
        saving={saving}
        waiting={uploading > 0 && t('Đang tải ảnh lên, xong mới lưu được.')}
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
