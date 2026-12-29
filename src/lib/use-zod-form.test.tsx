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
const onSubmit =
  vi.fn<(values: Values, changes: Partial<Values>, reset: unknown, opened: unknown) => void>()

function TestForm({
  values,
  record,
  serverError,
}: {
  values: Values
  record?: object
  serverError?: unknown
}) {
  const { register, submit, discard, formState } = useZodForm({
    schema,
    values,
    record,
    serverError,
    onSubmit,
  })
  return (
    <form onSubmit={submit}>
      <TextField label="Name" error={formState.errors.name?.message} {...register('name')} />
      <TextField label="City" error={formState.errors.city?.message} {...register('city')} />
      <TextField label="Tag" {...register('tags.0')} />
      <output aria-label="State">{formState.isDirty ? 'edited' : 'clean'}</output>
      <button type="submit">Save</button>
      <button type="button" onClick={discard}>
        Discard
      </button>
    </form>
  )
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
const status = () => screen.getByLabelText('State').textContent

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
      undefined,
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
      undefined,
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

  it('knows the record as it was when the edits began, until they are dropped', async () => {
    const versions = [1, 2, 3].map((version) => ({ version }))
    const form = (version: number, city: string) => (
      <TestForm values={{ ...ann, city }} record={versions[version]} />
    )
    const { rerender } = render(form(0, 'Hanoi'))
    rerender(form(1, 'Hue'))
    await replace('City', 'Vinh')
    rerender(form(2, 'Da Nang'))
    await save()
    expect(onSubmit.mock.lastCall?.[1]).toEqual({ city: 'Vinh' })
    expect(onSubmit.mock.lastCall?.[3]).toBe(versions[1])

    await userEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(field('City').value).toBe('Da Nang')
    await replace('City', 'Vinh')
    await save()
    expect(onSubmit.mock.lastCall?.[3]).toBe(versions[2])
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

  it('has words for a long text and a wrong email, if the schema has none', () => {
    const noWords = z.object({
      note: z.string().max(1000),
      email: z.union([z.literal(''), z.email()]),
    })
    const { error } = noWords.safeParse({ note: 'a'.repeat(1001), email: 'ann@' })
    expect(error?.issues.map(({ message }) => message)).toEqual([
      'Nhập tối đa 1.000 ký tự.',
      'Nhập địa chỉ email hợp lệ.',
    ])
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
