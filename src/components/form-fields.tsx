import { useId } from 'react'
import type { ComponentPropsWithRef, FocusEventHandler, ReactNode, Ref } from 'react'

import { cn, errorMessage } from '../lib/utils'
import { inputStyles } from './styles'

interface FieldProps {
  label: string
  /** Shown under the input in red, and marks the input invalid. */
  error?: string
  /** Help text under the input, hidden while there's an error. */
  hint?: string
  /** Applies to the wrapper (label, input and messages). */
  className?: string
}

function describedBy(id: string, error?: string, hint?: string) {
  if (error) return `${id}-error`
  if (hint) return `${id}-hint`
  return undefined
}

function Field({
  id,
  label,
  error,
  hint,
  className,
  children,
}: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="text-xs font-medium text-gray-600 dark:text-gray-400">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-gray-500 dark:text-gray-400">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

type InputProps = Omit<ComponentPropsWithRef<'input'>, 'className'> & FieldProps

export function TextField({ label, error, hint, className, id: idProp, ...props }: InputProps) {
  const generatedId = useId()
  const id = idProp ?? generatedId
  return (
    <Field id={id} label={label} error={error} hint={hint} className={className}>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={cn(inputStyles, 'aria-invalid:border-red-500')}
        {...props}
      />
    </Field>
  )
}

type TextareaProps = Omit<ComponentPropsWithRef<'textarea'>, 'className'> & FieldProps

export function TextareaField({
  label,
  error,
  hint,
  className,
  id: idProp,
  ...props
}: TextareaProps) {
  const generatedId = useId()
  const id = idProp ?? generatedId
  return (
    <Field id={id} label={label} error={error} hint={hint} className={className}>
      <textarea
        id={id}
        rows={4}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={cn(inputStyles, 'h-auto py-2 aria-invalid:border-red-500')}
        {...props}
      />
    </Field>
  )
}

type SelectProps = Omit<ComponentPropsWithRef<'select'>, 'className'> & FieldProps

export function SelectField({
  label,
  error,
  hint,
  className,
  id: idProp,
  children,
  ...props
}: SelectProps) {
  const generatedId = useId()
  const id = idProp ?? generatedId
  return (
    <Field id={id} label={label} error={error} hint={hint} className={className}>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={cn(inputStyles, 'pr-8 aria-invalid:border-red-500')}
        {...props}
      >
        {children}
      </select>
    </Field>
  )
}

interface ChoiceFieldProps<T extends string> extends FieldProps {
  options: ReadonlyArray<T>
  labels: Record<T, string>
  value: T | undefined
  /** Receives one of `options`, or undefined for the empty option. */
  onValueChange: (value: T | undefined) => void
  /** Adds a first option that clears the value, e.g. "All roles" in a filter. */
  emptyLabel?: string
  disabled?: boolean
  // What a form library needs besides the value: focus on errors, and touched state.
  name?: string
  ref?: Ref<HTMLSelectElement>
  onBlur?: FocusEventHandler<HTMLSelectElement>
}

/** A select over a fixed set of string literals, typed end to end (no casting `event.target.value`). */
export function ChoiceField<T extends string>({
  options,
  labels,
  value,
  onValueChange,
  emptyLabel,
  ...field
}: ChoiceFieldProps<T>) {
  return (
    <SelectField
      {...field}
      value={value ?? ''}
      onChange={(event) => onValueChange(options.find((option) => option === event.target.value))}
    >
      {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
      {options.map((option) => (
        <option key={option} value={option}>
          {labels[option]}
        </option>
      ))}
    </SelectField>
  )
}

/** The message of a failed submit, under the form. */
export function FormError({ error }: { error: unknown }) {
  return (
    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
      Couldn't save: {errorMessage(error)}
    </p>
  )
}
