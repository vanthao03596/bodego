import { useMutation } from '@tanstack/react-query'
import { useWatch } from 'react-hook-form'

import { FormColorField } from '../../components/color-field'
import { FormDialog } from '../../components/form-dialog'
import { FormCheckboxField, TextField } from '../../components/form-fields'
import { toast } from '../../components/toaster'
import { useZodForm } from '../../lib/use-zod-form'
import { colorFormSchema, colorsResource } from './api'
import type { Color } from './api'
import { m } from '../../lib/text'

interface ColorDialogProps {
  /** The color to edit, or null for a new one. */
  color: Color | null
  /** The option value that it's for. It finds its color by the name, so that can't change here. */
  value?: string
  onClose: () => void
}

export function ColorDialog({ color, value, onClose }: ColorDialogProps) {
  const create = useMutation(colorsResource.mutations.create())
  const update = useMutation(colorsResource.mutations.update(color?.id ?? 0))
  const save = color ? update : create
  const done = {
    onSuccess: (saved: Color) => {
      onClose()
      toast.success(m.colors_saved_color({ name: saved.name }))
    },
  }
  const {
    register,
    control,
    submit,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: colorFormSchema,
    values: {
      name: color?.name ?? value ?? '',
      hex: color?.hex ?? '#808080',
      two: Boolean(color?.hex2),
      hex2: color?.hex2 ?? '#ffffff',
    },
    serverError: save.error,
    // `two` and `hex2` make one field, so the whole color goes.
    onSubmit: (input) => (color ? update.mutate(input, done) : create.mutate(input, done)),
  })
  const two = useWatch({ control, name: 'two' })

  return (
    <FormDialog
      title={
        value === undefined
          ? color
            ? m.colors_edit_color()
            : m.colors_add_color()
          : m.colors_of({ name: value })
      }
      submitLabel={m.save()}
      pending={save.isPending}
      error={save.error}
      disabled={!isDirty}
      onSubmit={submit}
      onClose={onClose}
    >
      {value === undefined ? (
        <TextField
          label={m.name()}
          autoComplete="off"
          hint={m.colors_values_of_options()}
          error={errors.name?.message}
          {...register('name')}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {m.colors_saved_right_away_and_used({ name: value })}
        </p>
      )}
      <div className={two ? 'grid gap-4 sm:grid-cols-2' : undefined}>
        <FormColorField
          control={control}
          name="hex"
          label={two ? m.colors_first_color() : m.color()}
        />
        {two && <FormColorField control={control} name="hex2" label={m.colors_second_color()} />}
      </div>
      <FormCheckboxField control={control} name="two" label={m.colors_two_colors()} />
    </FormDialog>
  )
}
