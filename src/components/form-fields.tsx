import {
  Checkbox,
  CheckboxGroup as UiCheckboxGroup,
  CheckboxIndicator,
} from '@ui-sdk/react/checkbox'
import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/react/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select'
import { Textarea } from '@ui-sdk/react/textarea'
import type { ComponentProps, ReactNode, Ref } from 'react'
import { useController } from 'react-hook-form'
import type { Control, FieldPath, FieldPathByValue, FieldValues } from 'react-hook-form'

import { cn, errorMessage } from '../lib/utils'
import { Input } from './input'
import { t } from '../lib/text'

export interface FieldProps {
  label: string
  /** Shown under the input in red, and marks the input invalid. */
  error?: string
  /** Help text under the input, hidden while there's an error. */
  hint?: string
  /** Applies to the wrapper (label, input and messages). */
  className?: string
}

export function LabelledField({
  label,
  error,
  hint,
  className,
  children,
}: FieldProps & { children: ReactNode }) {
  return (
    <Field invalid={error !== undefined} className={className}>
      <FieldLabel>{label}</FieldLabel>
      {children}
      {error !== undefined ? (
        <FieldError match>{error}</FieldError>
      ) : (
        hint && <FieldDescription>{hint}</FieldDescription>
      )}
    </Field>
  )
}

type InputProps = Omit<ComponentProps<typeof Input>, 'className'> & FieldProps

export function TextField({ label, error, hint, className, ...props }: InputProps) {
  return (
    <LabelledField label={label} error={error} hint={hint} className={className}>
      <Input {...props} />
    </LabelledField>
  )
}

type TextareaProps = Omit<ComponentProps<typeof Textarea>, 'className'> & FieldProps

export function TextareaField({ label, error, hint, className, ...props }: TextareaProps) {
  return (
    <LabelledField label={label} error={error} hint={hint} className={className}>
      <Textarea rows={4} {...props} />
    </LabelledField>
  )
}

interface SelectOption<T extends string = string> {
  value: T
  label: string
  disabled?: boolean
}

/** Records as options, such as locations. */
export const recordOptions = (records: ReadonlyArray<{ id: number; name: string }>) =>
  records.map(({ id, name }) => ({ value: String(id), label: name }))

/** What a form library needs besides the value: focus on errors, and touched state. */
interface ControlProps {
  name?: string
  ref?: Ref<HTMLButtonElement>
  onBlur?: () => void
  disabled?: boolean
}

interface SelectFieldProps<T extends string> extends FieldProps, ControlProps {
  options: ReadonlyArray<SelectOption<T>>
  value: T
  onValueChange: (value: T) => void
}

/** A choice from a list. An option that stands for no choice has '' as its value. */
export function SelectField<T extends string>({
  options,
  value,
  onValueChange,
  name,
  disabled,
  ref,
  onBlur,
  ...field
}: SelectFieldProps<T>) {
  return (
    <LabelledField {...field}>
      <Select<T>
        items={[...options]}
        value={value}
        onValueChange={(next) => {
          if (next !== null) onValueChange(next)
        }}
        name={name}
        disabled={disabled}
      >
        <SelectTrigger ref={ref} onBlur={onBlur}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
              <SelectItemIndicator />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </LabelledField>
  )
}

export interface FormFieldProps<
  TValues extends FieldValues,
  TName extends FieldPath<TValues>,
  TOutput,
> {
  // `TOutput` is what the form submits after parsing; it doesn't matter to a field.
  control: Control<TValues, unknown, TOutput>
  name: TName
}

/** `SelectField` for a text value in a form. */
export function FormSelectField<
  TValues extends FieldValues,
  TName extends FieldPathByValue<TValues, string>,
  TOutput,
>({
  control,
  name,
  ...props
}: FormFieldProps<TValues, TName, TOutput> &
  Pick<SelectFieldProps<string>, 'label' | 'hint' | 'className' | 'options' | 'disabled'>) {
  const { field, fieldState } = useController({ control, name })
  const { onChange, ...rest } = field
  return (
    <SelectField onValueChange={onChange} error={fieldState.error?.message} {...rest} {...props} />
  )
}

interface RecordFieldProps extends FieldProps, ControlProps {
  options: ReadonlyArray<{ id: number; name: string }>
  value: number | null | undefined
  /** Receives the id of the chosen record, or null for the empty option. */
  onValueChange: (id: number | null) => void
  /** Adds a first option for no record, e.g. "Any" in a filter. */
  emptyLabel?: string
}

/** A select over records, such as locations or sales channels. */
export function RecordField({
  options,
  value,
  onValueChange,
  emptyLabel,
  ...field
}: RecordFieldProps) {
  return (
    <SelectField
      {...field}
      options={[
        ...(emptyLabel === undefined ? [] : [{ value: '', label: emptyLabel }]),
        ...recordOptions(options),
      ]}
      value={String(value ?? '')}
      onValueChange={(id) => onValueChange(id === '' ? null : Number(id))}
    />
  )
}

interface ChoiceFieldProps<T extends string> extends FieldProps, ControlProps {
  options: ReadonlyArray<T>
  labels: Record<T, string>
  value: T | undefined
  /** Receives one of `options`, or undefined for the empty option. */
  onValueChange: (value: T | undefined) => void
  /** Adds a first option that clears the value, e.g. "All roles" in a filter. */
  emptyLabel?: string
}

/** A select over a fixed set of string literals, typed end to end. */
export function ChoiceField<T extends string>({
  options,
  labels,
  value,
  onValueChange,
  emptyLabel,
  ...field
}: ChoiceFieldProps<T>) {
  return (
    <SelectField<T | ''>
      {...field}
      options={[
        ...(emptyLabel === undefined ? [] : [{ value: '' as const, label: emptyLabel }]),
        ...options.map((option) => ({ value: option, label: labels[option] })),
      ]}
      value={value ?? ''}
      onValueChange={(next) => onValueChange(next === '' ? undefined : next)}
    />
  )
}

/** `ChoiceField` for one of a fixed set in a form. */
export function FormChoiceField<
  TValues extends FieldValues,
  TName extends FieldPathByValue<TValues, T>,
  TOutput,
  T extends string,
>({
  control,
  name,
  ...props
}: FormFieldProps<TValues, TName, TOutput> &
  Pick<ChoiceFieldProps<T>, 'label' | 'error' | 'hint' | 'options' | 'labels'>) {
  const { field } = useController({ control, name })
  const { onChange, ...rest } = field
  return <ChoiceField onValueChange={onChange} {...rest} {...props} />
}

interface CheckboxFieldProps
  extends Pick<FieldProps, 'label' | 'hint' | 'className'>, ControlProps {
  checked: boolean | 'indeterminate'
  onCheckedChange: (checked: boolean) => void
}

export function CheckboxField({
  label,
  hint,
  className,
  onCheckedChange,
  ...props
}: CheckboxFieldProps) {
  return (
    <Field className={cn('flex-row items-start gap-2', className)}>
      <Checkbox
        className="mt-0.5"
        onCheckedChange={(checked) => onCheckedChange(checked === true)}
        {...props}
      >
        <CheckboxIndicator />
      </Checkbox>
      <div>
        <FieldLabel className="text-sm font-normal">{label}</FieldLabel>
        {hint && <FieldDescription>{hint}</FieldDescription>}
      </div>
    </Field>
  )
}

/** `CheckboxField` for a yes or no in a form. */
export function FormCheckboxField<
  TValues extends FieldValues,
  TName extends FieldPathByValue<TValues, boolean>,
  TOutput,
>({
  control,
  name,
  ...props
}: FormFieldProps<TValues, TName, TOutput> & Pick<FieldProps, 'label' | 'hint' | 'className'>) {
  const { field } = useController({ control, name })
  const { onChange, value, ...rest } = field
  return <CheckboxField checked={value} onCheckedChange={onChange} {...rest} {...props} />
}

/** Checkboxes for choosing any number of records, such as a customer's groups. */
export function CheckboxGroup({
  label,
  options,
  value,
  onValueChange,
  empty,
}: {
  label: string
  options: ReadonlyArray<{ id: number; name: string }>
  value: ReadonlyArray<number>
  onValueChange: (value: Array<number>) => void
  /** Shown when there's nothing to choose from. */
  empty: string
}) {
  if (options.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>
  return (
    <UiCheckboxGroup
      aria-label={label}
      className="grid justify-items-start gap-2"
      value={value.map(String)}
      onValueChange={(next) => onValueChange(next.map(Number))}
    >
      {options.map(({ id, name }) => (
        <label data-slot="label" key={id} className="gap-2">
          <Checkbox value={String(id)}>
            <CheckboxIndicator />
          </Checkbox>
          {name}
        </label>
      ))}
    </UiCheckboxGroup>
  )
}

/** What's wrong with a part of a form that has no field of its own to say it. */
export const ErrorText = ({ children }: { children: string | undefined }) =>
  children && (
    <p role="alert" className="text-xs text-danger">
      {children}
    </p>
  )

/** The message of a failed submit, under the form. */
export function FormError({ error, className }: { error: unknown; className?: string }) {
  return (
    <p role="alert" className={cn('text-sm text-danger', className)}>
      {t('Không lưu được: {error}', { error: errorMessage(error) })}
    </p>
  )
}
