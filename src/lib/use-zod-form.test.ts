import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { ApiError } from './api/errors'
import { useZodForm } from './use-zod-form'

const schema = z.object({
  name: z.string().trim().min(2, 'Too short.'),
  role: z.enum(['admin', 'viewer']),
})
interface Props {
  initial: z.input<typeof schema>
  serverError?: unknown
}

function setup(initial: Props['initial'] = { name: 'Ann', role: 'viewer' }) {
  const initialProps: Props = { initial }
  return renderHook(
    (props: Props) => useZodForm(schema, props.initial, { serverError: props.serverError }),
    { initialProps },
  )
}

describe('useZodForm', () => {
  it('returns all parsed values, and the edited ones as changes', () => {
    const { result } = setup()
    act(() => result.current.setValue('name', '  Bea '))
    expect(result.current.dirty).toBe(true)
    let valid: ReturnType<typeof result.current.validate> = null
    act(() => void (valid = result.current.validate()))
    expect(valid).toEqual({ values: { name: 'Bea', role: 'viewer' }, changes: { name: 'Bea' } })
  })

  it('updates untouched fields, and keeps edited ones, when the record changes', () => {
    const { result, rerender } = setup()
    rerender({ initial: { name: 'Ann', role: 'admin' } })
    expect(result.current.values).toEqual({ name: 'Ann', role: 'admin' })
    expect(result.current.dirty).toBe(false)

    act(() => result.current.setValue('name', 'Bea'))
    rerender({ initial: { name: 'Anna', role: 'viewer' } })
    expect(result.current.values).toEqual({ name: 'Bea', role: 'viewer' })
    expect(result.current.dirty).toBe(true)
  })

  it('treats a field set back to its original value as untouched', () => {
    const { result, rerender } = setup()
    act(() => result.current.setValue('name', 'Bea'))
    act(() => result.current.setValue('name', 'Ann'))
    expect(result.current.dirty).toBe(false)
    rerender({ initial: { name: 'Anna', role: 'viewer' } })
    expect(result.current.values.name).toBe('Anna')
  })

  it('is clean once the saved record comes back', () => {
    const { result, rerender } = setup()
    act(() => result.current.setValue('name', 'Bea'))
    rerender({ initial: { name: 'Bea', role: 'viewer' } })
    expect(result.current.dirty).toBe(false)
  })

  it('shows client errors, and server errors for fields it has', () => {
    const { result, rerender } = setup({ name: 'A', role: 'viewer' })
    let valid: unknown
    act(() => void (valid = result.current.validate()))
    expect(valid).toBeNull()
    expect(result.current.errors).toEqual({ name: 'Too short.' })

    act(() => result.current.reset())
    const serverError = new ApiError('Conflict', 409, { name: 'Taken.', other: 'Ignored.' })
    rerender({ initial: { name: 'A', role: 'viewer' }, serverError })
    expect(result.current.errors).toEqual({ name: 'Taken.' })
  })
})
