import { Controller } from 'react-hook-form'

import { CheckboxField, TextField } from '../../../../components/form-fields'
import { FormFooter, FormSection } from '../../../../components/record'
import { roleInputSchema } from '../../../../features/roles/api'
import type { Role, RoleInput } from '../../../../features/roles/api'
import { permissionGroups, togglePermission } from '../../../../lib/auth/permissions'
import type { Permission } from '../../../../lib/auth/permissions'
import { useZodForm } from '../../../../lib/use-zod-form'
import { t } from '../../../../lib/text'

interface RoleFormProps {
  values: RoleInput
  /** The one being edited. */
  record?: Role
  submitLabel: string
  saving: boolean
  error: Error | null
  onSubmit: (
    values: RoleInput,
    changes: Partial<RoleInput>,
    reset: (saved: RoleInput) => void,
    opened: Role | undefined,
  ) => void
}

export function RoleForm({ values, record, submitLabel, saving, error, onSubmit }: RoleFormProps) {
  const {
    register,
    control,
    submit,
    discard,
    formState: { errors, isDirty },
  } = useZodForm({ schema: roleInputSchema, values, record, serverError: error, onSubmit })

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={saving} className="min-w-0 space-y-page">
        <FormSection title={t('Thông tin')}>
          <TextField
            label={t('Tên')}
            autoComplete="off"
            error={errors.name?.message}
            {...register('name')}
          />
          <TextField
            label={t('Mô tả')}
            autoComplete="off"
            hint={t('Hiện khi chọn vai trò cho nhân viên.')}
            error={errors.description?.message}
            {...register('description')}
          />
        </FormSection>
        <FormSection
          title={t('Được làm gì')}
          description={t('Quyền đi kèm được chọn giúp bạn: muốn hoàn tiền thì phải xem được đơn.')}
        >
          <Controller
            control={control}
            name="permissions"
            render={({ field, fieldState }) => (
              <div className="grid items-start gap-x-8 gap-y-6 sm:grid-cols-2">
                {permissionGroups.map(({ label, permissions }) => (
                  <Group
                    key={label}
                    label={label}
                    permissions={permissions}
                    chosen={field.value}
                    disabled={saving}
                    onChange={field.onChange}
                  />
                ))}
                {fieldState.error && (
                  <p role="alert" className="text-sm text-danger sm:col-span-2">
                    {fieldState.error.message}
                  </p>
                )}
              </div>
            )}
          />
        </FormSection>
      </fieldset>
      <FormFooter
        needs="admin"
        dirty={isDirty}
        saving={saving}
        error={error}
        submitLabel={submitLabel}
        onDiscard={discard}
      />
    </form>
  )
}

function Group({
  label,
  permissions,
  chosen,
  disabled,
  onChange,
}: {
  label: string
  permissions: Partial<Record<Permission, string>>
  chosen: ReadonlyArray<string>
  disabled: boolean
  onChange: (chosen: Array<string>) => void
}) {
  return (
    <div role="group" aria-label={label} className="grid gap-2">
      <h3 className="text-sm font-semibold">{label}</h3>
      {(Object.entries(permissions) as Array<[Permission, string]>).map(([permission, name]) => (
        <CheckboxField
          key={permission}
          label={name}
          disabled={disabled}
          checked={chosen.includes(permission)}
          // Sorted as the API sorts them, so that ticking back is no change.
          onCheckedChange={(on) => onChange(togglePermission(chosen, permission, on).toSorted())}
        />
      ))}
    </div>
  )
}
