import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import type { UserEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import { fakeApi, openApp, problem, staff } from './app'

const page = (items: Array<unknown>) => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 100,
  pageCount: 1,
})

/** The parts of a date box: hour, minute, day, month and year. */
const parts = (label: string) =>
  within(screen.getByRole('group', { name: label })).getAllByRole<HTMLInputElement>('spinbutton')
const shown = (label: string) => parts(label).map(({ value }) => value)
/** Types a day only, as someone does who doesn't care about the time. */
const typeDay = async (user: UserEvent, label: string, digits: string) => {
  await user.click(parts(label)[2])
  await user.keyboard(digits)
}

let api: ReturnType<typeof fakeApi>
const posted = <T,>(path: string) =>
  api.requests.filter((request) => request.method === 'POST' && request.path === path).at(-1)
    ?.body as T | undefined
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace')
  api.on['GET /v1/customer-groups'] = () => page([])
  api.on['GET /v1/categories'] = () => page([])
  api.on['GET /v1/channels'] = () => page([{ id: 1, name: 'Website', productCount: 0 }])
  // What's sent is all that matters here.
  api.on['POST /v1/discounts'] = api.on['POST /v1/products'] = () => problem(500, 'Đang bận.')
})

describe('the end of a discount', () => {
  const sent = () => posted<{ endsAt: string | null }>('/v1/discounts')
  const open = async (user: UserEvent) => {
    await openApp('/discounts/new')
    await user.type(await screen.findByLabelText('Tên'), 'Tết')
    await user.type(screen.getByLabelText('Giảm (%)'), '10')
    await user.type(screen.getByLabelText(/^Mã giảm giá/), 'TET')
  }
  const create = (user: UserEvent) =>
    user.click(screen.getByRole('button', { name: 'Tạo khuyến mãi' }))

  it('is the end of the day when only the day is typed', async () => {
    const user = userEvent.setup()
    await open(user)
    await typeDay(user, 'Kết thúc', '31122030')
    await create(user)
    expect(shown('Kết thúc')).toEqual(['23', '59', '31', '12', '2030'])
    await waitFor(() => expect(sent()?.endsAt).toBe('2030-12-31T16:59:59.999Z'))
  })

  it('is that too when Enter saves the form right after', async () => {
    const user = userEvent.setup()
    await open(user)
    await typeDay(user, 'Kết thúc', '31122030{Enter}')
    await waitFor(() => expect(sent()?.endsAt).toBe('2030-12-31T16:59:59.999Z'))
  })

  it('is not dropped when a part is missing, only when all of it is erased', async () => {
    const user = userEvent.setup()
    await open(user)
    await typeDay(user, 'Kết thúc', '3112')
    await create(user)
    expect(await screen.findByText('Ngày này chưa nhập đủ.')).toBeTruthy()
    await waitFor(() => expect(parts('Kết thúc')).toContain(document.activeElement))
    expect(sent()).toBeUndefined()

    await user.click(parts('Kết thúc')[3])
    await user.keyboard('{Delete}{ArrowLeft}{Delete}')
    await create(user)
    await waitFor(() => expect(sent()).toMatchObject({ endsAt: null }))
  })

  it('is not dropped when a part of it is erased', async () => {
    const user = userEvent.setup()
    await open(user)
    await typeDay(user, 'Kết thúc', '31122030{Tab}{Tab}')
    await user.click(parts('Kết thúc')[0])
    await user.keyboard('{Delete}')
    await create(user)
    expect(await screen.findByText('Ngày này chưa nhập đủ.')).toBeTruthy()
    expect(sent()).toBeUndefined()

    await user.click(parts('Kết thúc')[0])
    await user.keyboard('18')
    await create(user)
    await waitFor(() => expect(sent()?.endsAt).toBe('2030-12-31T11:59:00.000Z'))
  })
})

describe('the day a product goes on sale', () => {
  it('is the start of the day that is typed, never now', async () => {
    const user = userEvent.setup()
    const label = 'Bán trên Website từ'
    const sent = () =>
      posted<{ channels: Array<{ publishAt: string | null }> }>('/v1/products')?.channels
    await openApp('/products/new')
    await user.type(await screen.findByLabelText('Tên'), 'Bag')
    await user.type(screen.getByLabelText(/^Giá(,|$)/), '100000')
    await user.click(screen.getByRole('checkbox', { name: 'Website' }))
    await user.click(screen.getByRole('button', { name: 'Hẹn ngày bán trên Website' }))
    await typeDay(user, label, '0101')
    await user.click(screen.getByRole('button', { name: 'Tạo sản phẩm' }))
    expect(await screen.findByText('Ngày này chưa nhập đủ.')).toBeTruthy()
    await waitFor(() => expect(parts(label)).toContain(document.activeElement))
    expect(sent()).toBeUndefined()

    await user.click(parts(label)[4])
    await user.keyboard('2030')
    await user.click(screen.getByRole('button', { name: 'Tạo sản phẩm' }))
    await waitFor(() =>
      expect(sent()).toEqual([{ channelId: 1, publishAt: '2029-12-31T17:00:00.000Z' }]),
    )
  })
})
