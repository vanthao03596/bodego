import { render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { TextField } from '../components/form-fields'
import { ApiError } from './api/errors'
import { useZodForm } from './use-zod-form'

const schema = z.object({
  name: z.string().trim().min(2, 'Too short.'),
  city: z.string(),
  tags: z.array(z.string()),
})
type Values = z.input<typeof schema>

const ann: Values = { name: 'Ann', city: 'Hanoi', tags: ['a'] }
const onSubmit = vi.fn<(values: Values, changes: Partial<Values>) => void>()

function TestForm({ values, serverError }: { values: Values; serverError?: unknown }) {
  const { register, submit, formState } = useZodForm({ schema, values, serverError, onSubmit })
  return (
    <form onSubmit={submit}>
      <TextField label="Name" error={formState.errors.name?.message} {...register('name')} />
      <TextField label="City" error={formState.errors.city?.message} {...register('city')} />
      <TextField label="Tag" {...register('tags.0')} />
      <output>{formState.isDirty ? 'edited' : 'clean'}</output>
      <button type="submit">Save</button>
    </form>
  )
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
const status = () => screen.getByRole('status').textContent

async function replace(label: string, text: string) {
  const user = userEvent.setup()
  await user.clear(field(label))
  await user.type(field(label), text)
}
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }))

describe('useZodForm', () => {
  it('submits all parsed values, and the edited ones as changes', async () => {
    render(<TestForm values={ann} />)
    expect(status()).toBe('clean')
    await replace('Name', '  Bea ')
    expect(status()).toBe('edited')
    await save()
    expect(onSubmit).toHaveBeenLastCalledWith(
      { ...ann, name: 'Bea' },
      { name: 'Bea' },
      expect.any(Function),
    )
  })

  it('counts an edit inside a nested field as a change to that field', async () => {
    render(<TestForm values={ann} />)
    await replace('Tag', 'b')
    await save()
    expect(onSubmit).toHaveBeenLastCalledWith(
      { ...ann, tags: ['b'] },
      { tags: ['b'] },
      expect.any(Function),
    )
  })

  it('updates unedited fields, and keeps edited ones, when the record changes', async () => {
    const { rerender } = render(<TestForm values={ann} />)
    rerender(<TestForm values={{ ...ann, city: 'Hue' }} />)
    expect(field('City').value).toBe('Hue')
    expect(status()).toBe('clean')

    await replace('Name', 'Bea')
    rerender(<TestForm values={{ ...ann, name: 'Anna', city: 'Da Nang' }} />)
    expect(field('Name').value).toBe('Bea')
    expect(field('City').value).toBe('Da Nang')
    expect(status()).toBe('edited')

    await save()
    expect(onSubmit.mock.lastCall?.[1]).toEqual({ name: 'Bea' })
  })

  it('treats a field set back to its original value as unedited', async () => {
    const { rerender } = render(<TestForm values={ann} />)
    await replace('Name', 'Bea')
    await replace('Name', 'Ann')
    expect(status()).toBe('clean')
    rerender(<TestForm values={{ ...ann, name: 'Anna' }} />)
    expect(field('Name').value).toBe('Anna')
  })

  it('is clean once the saved record comes back', async () => {
    const { rerender } = render(<TestForm values={ann} />)
    await replace('Name', 'Bea')
    rerender(<TestForm values={{ ...ann, name: 'Bea' }} />)
    expect(status()).toBe('clean')
  })

  it('shows what is wrong, focuses it, and does not submit', async () => {
    onSubmit.mockClear()
    render(<TestForm values={ann} />)
    await replace('Name', 'B')
    await save()
    await screen.findByText('Too short.')
    expect(document.activeElement).toBe(field('Name'))
    expect(onSubmit).not.toHaveBeenCalled()

    await userEvent.type(field('Name'), 'ea')
    expect(screen.queryByText('Too short.')).toBeNull()
  })

  it('shows API messages next to their fields, and still lets the user submit again', async () => {
    onSubmit.mockClear()
    const { rerender } = render(<TestForm values={ann} />)
    await replace('Name', 'Bea')
    const serverError = new ApiError('Conflict', 409, { other: 'Ignored.', name: 'Taken.' })
    rerender(<TestForm values={ann} serverError={serverError} />)
    await screen.findByText('Taken.')
    expect(screen.queryByText('Ignored.')).toBeNull()
    expect(document.activeElement).toBe(field('Name'))

    await save()
    expect(onSubmit).toHaveBeenCalledOnce()
  })
})
