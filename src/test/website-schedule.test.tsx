import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { ContentInput, OwnPage, PageDetails, Schedule } from '../features/website/model'
import type { Plan } from '../features/website/times'
import { button, fakeApi, openApp, page, problem, staff, typeDate } from './app'
import { block } from './website'

type User = ReturnType<typeof userEvent.setup>

const usual: OwnPage = {
  id: 1,
  title: 'Trang sale',
  handle: 'sale',
  address: 'sale',
  description: '',
  showTitle: true,
  inFooter: false,
  policy: '',
  visible: true,
  publishedAt: '2026-12-01T00:00:00Z',
  draft: null,
  schedule: null,
  webUrl: 'https://shop.example',
  blocks: [block(1, 'text', { title: 'Ngày thường' })],
}
const hour = 3_600_000
const inHours = (hours: number) => new Date(Date.now() + hours * hour).toISOString()
const waiting: Schedule = {
  startsAt: '2099-09-08T17:00:00Z',
  endsAt: '2099-09-10T16:59:00Z',
  running: false,
  hides: false,
  savedAt: '2026-12-30T07:05:00Z',
  savedBy: 'Grace',
}
const running: Schedule = { ...waiting, startsAt: '2026-12-01T00:00:00Z', running: true }

let api: ReturnType<typeof fakeApi>
/** The page as staff go on from it, and the version that waits. */
let now: OwnPage
let next: OwnPage
const path = '/v1/website-pages/1/schedule'
beforeEach(() => {
  api = fakeApi()
  api.signedIn = staff(7, 'Grace', 'editor')
  now = usual
  next = { ...usual, blocks: [block(1, 'text', { title: 'Giảm 30%' })] }
  api.on['GET /v1/website-versions/0'] = () => ({
    logoImageId: null,
    brandColor: '#2b3a63',
    groundColor: '#f3f1ec',
    fonts: 'modern',
    blocks: [],
  })
  api.on['GET /v1/website-pages'] = () => {
    const { blocks: _blocks, draft, ...row } = now
    return page([{ ...row, draft: draft !== null }])
  }
  api.on['GET /v1/website-pages/1'] = () => now
  api.on[`GET ${path}`] = () =>
    now.schedule ? { ...next, schedule: now.schedule } : problem(404, '')
  const store = (body: unknown) => {
    const { blocks } = body as Partial<ContentInput<PageDetails>>
    if (!blocks) return
    const [{ title }] = blocks
    next = { ...next, blocks: [block(1, 'text', { title })] }
  }
  const savedAt = () => new Date().toISOString()
  api.on[`PUT ${path}`] = (body) => {
    const { startsAt, endsAt } = body as Plan
    store(body)
    const schedule = { ...waiting, startsAt: startsAt ?? inHours(0), endsAt, savedAt: savedAt() }
    now = { ...now, draft: null, schedule: { ...schedule, running: startsAt === null } }
    return now
  }
  api.on[`PATCH ${path}`] = (body) => {
    const { startsAt = now.schedule?.startsAt, endsAt = now.schedule?.endsAt ?? null } =
      body as Partial<Plan>
    store(body)
    if (startsAt === null) now = { ...next, schedule: null }
    else if (startsAt && now.schedule) {
      const schedule = { ...now.schedule, startsAt, endsAt, savedAt: savedAt() }
      now = { ...now, schedule: schedule.running && !endsAt ? null : schedule }
    }
    return now
  }
  api.on[`DELETE ${path}`] = () => {
    now = {
      ...next,
      draft: now.schedule?.running ? null : { savedAt: savedAt(), savedBy: 'Grace' },
      schedule: null,
    }
    return null
  }
})

const strip = () => screen.findByRole('region', { name: 'Hẹn giờ đăng' })
const press = async (user: User, name: string) => user.click(await button(name))
const plan = async (user: User) => {
  await press(user, 'Cách đăng khác')
  await user.click(await screen.findByRole('menuitem', { name: 'Hẹn giờ đăng' }))
  return screen.findByRole('dialog', { name: 'Hẹn giờ đăng' })
}
const openText = async (user: User) =>
  user.click(await screen.findByRole('button', { name: /^Đoạn chữ/ }))
const type = async (user: User, title: string) => {
  if (!screen.queryByRole('textbox', { name: 'Tiêu đề' })) await openText(user)
  fireEvent.change(await screen.findByRole('textbox', { name: 'Tiêu đề' }), {
    target: { value: title },
  })
}
const said = (text: string | RegExp) => screen.findByText(text)
const status = () => document.querySelector('header [role=status]')?.textContent
const text = (title: string) =>
  screen.findByRole('button', { name: new RegExp(`^Đoạn chữ.*${title}`) })

describe('Publishing at a time', () => {
  it('asks when, and takes what is not saved along', async () => {
    const user = userEvent.setup()
    await openApp('/website/pages/1')
    await type(user, 'Giảm 30%')
    const dialog = await plan(user)
    // It starts with the next midnight.
    const start = within(dialog).getByRole('group', { name: 'Bắt đầu' })
    expect(within(start).getAllByRole<HTMLInputElement>('spinbutton')[0].value).toBe('00')
    await typeDate(user, 'Bắt đầu', '000009092020')
    await user.click(within(dialog).getByRole('button', { name: 'Hẹn giờ đăng' }))
    await said('Chọn một lúc sau bây giờ.')
    await typeDate(user, 'Bắt đầu', '000009092099')
    await typeDate(user, 'Kết thúc', '235908092099')
    await user.click(within(dialog).getByRole('button', { name: 'Hẹn giờ đăng' }))
    await said('Thời điểm kết thúc phải sau thời điểm bắt đầu.')
    expect(api.sent('PUT')).toEqual([])
    await typeDate(user, 'Kết thúc', '235910092099')
    await user.click(within(dialog).getByRole('button', { name: 'Hẹn giờ đăng' }))

    within(await strip()).getByText(/^Từ 00:00 09\/09\/2099 đến 23:59 10\/09\/2099 /)
    expect(api.sent('PUT')).toEqual([
      expect.objectContaining({
        startsAt: '2099-09-08T17:00:00.000Z',
        endsAt: '2099-09-10T16:59:00.000Z',
        blocks: [expect.objectContaining({ id: 1, title: 'Giảm 30%' })],
        seen: expect.objectContaining({ title: 'Trang sale', blocks: usual.blocks }),
      }),
    ])
    // The page is as customers see it again, with nothing left to save.
    await user.click(await text('Ngày thường'))
    expect(await button('Đăng')).toHaveProperty('disabled', true)
  })

  it('takes the place of what was scheduled, or starts at once', async () => {
    const user = userEvent.setup()
    now = { ...usual, schedule: waiting }
    await openApp('/website/pages/1')
    const dialog = await plan(user)
    within(dialog).getByText(/Bản này thay cho bản đang hẹn lúc 00:00 09\/09\/2099/)
    await user.click(within(dialog).getByRole('checkbox', { name: /^Bắt đầu ngay bây giờ/ }))
    expect(within(dialog).queryByRole('group', { name: 'Bắt đầu' })).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Đăng ngay' }))
    await said(/^Đã đăng\. Đến 23:59 10\/09\/2099 trang trở lại như trước/)
    expect(api.sent('PUT')).toEqual([
      expect.objectContaining({ startsAt: null, endsAt: '2099-09-10T16:59:00.000Z' }),
    ])
    // While it's running, another one has to wait.
    within(await strip()).getByText(/^Khách đang thấy bản hẹn giờ/)
    expect(screen.queryByRole('button', { name: 'Cách đăng khác' })).toBeNull()
  })

  it('has a version that is edited apart from the page', async () => {
    const user = userEvent.setup()
    now = { ...usual, schedule: waiting }
    const { router } = await openApp('/website/pages/1')
    await press(user, 'Mở bản hẹn giờ')
    await screen.findByRole('heading', { name: 'Bản hẹn giờ' })
    expect(router.state.location.search).toEqual({ scheduled: true })
    expect(status()).toBe('Khách chưa thấy bản này')
    expect(screen.queryByRole('button', { name: 'Lưu nháp' })).toBeNull()
    await type(user, 'Giảm 50%')
    fireEvent.keyDown(window, { key: 's', ctrlKey: true })
    await said('Đã lưu bản hẹn giờ.')
    expect(api.sent('PATCH')).toEqual([
      {
        blocks: [expect.objectContaining({ title: 'Giảm 50%' })],
        seen: { blocks: [block(1, 'text', { title: 'Giảm 30%' })] },
        running: false,
      },
    ])
    await waitFor(() => expect(status()).toBe('Khách chưa thấy bản này'))
    // The step can still be taken back.
    await press(user, 'Hoàn tác')
    expect(status()).toBe('Có thay đổi chưa lưu')
    await press(user, 'Làm lại')

    await press(user, 'Đổi giờ')
    await typeDate(user, 'Kết thúc', '120011092099')
    const times = screen.getByRole('dialog', { name: 'Đổi giờ' })
    await user.click(within(times).getByRole('button', { name: 'Lưu' }))
    await said('Đã đổi giờ.')
    expect(api.sent('PATCH').at(-1)).toEqual({
      running: false,
      startsAt: '2099-09-08T17:00:00.000Z',
      endsAt: '2099-09-11T05:00:00.000Z',
    })

    await press(user, 'Về trang hiện tại')
    await text('Ngày thường')
    expect(router.state.location.search).toEqual({})
    await press(user, 'Mở bản hẹn giờ')
    await text('Giảm 50%')
    await press(user, 'Đăng ngay')
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Đăng ngay' }),
    )
    await said(/^Đã đăng/)
    expect(api.sent('PATCH').at(-1)).toMatchObject({ running: false, startsAt: null })
    await screen.findByRole('heading', { name: /Trang sale/ })
    expect(router.state.location.search).toEqual({})
  })

  it('can be called off, or end early', async () => {
    const user = userEvent.setup()
    now = { ...usual, schedule: waiting }
    const { router } = await openApp('/website/pages/1?scheduled=true')
    await press(user, 'Hủy lịch')
    const dialog = await screen.findByRole('alertdialog')
    within(dialog).getByText(/Bạn vẫn còn nó trong bản nháp/)
    await user.click(within(dialog).getByRole('button', { name: 'Hủy lịch' }))
    await said('Đã hủy lịch.')
    await text('Giảm 30%')
    expect(router.state.location.search).toEqual({})
    expect(screen.queryByRole('region', { name: 'Hẹn giờ đăng' })).toBeNull()
    expect(await button('Đăng')).toHaveProperty('disabled', false)

    // What waits during a sale is what customers saw before.
    now = { ...now, draft: null, schedule: running }
    next = usual
    await act(() => router.options.context.queryClient.invalidateQueries())
    await type(user, 'Giảm 40%')
    await press(user, 'Kết thúc ngay')
    const ending = await screen.findByRole('alertdialog')
    within(ending).getByText(/Những gì bạn chưa lưu ở đây sẽ mất/)
    await user.click(within(ending).getByRole('button', { name: 'Kết thúc ngay' }))
    await said(/^Đã kết thúc/)
    await text('Ngày thường')
    expect(status()).toBe('Khách đang thấy bản này')
  })

  it('keeps what is not saved when the time comes', async () => {
    const user = userEvent.setup()
    now = { ...usual, schedule: { ...waiting, startsAt: inHours(-0.001) } }
    const { router } = await openApp('/website/pages/1?scheduled=true')
    await type(user, 'Giảm 50%')
    now = { ...next, schedule: { ...running, endsAt: inHours(-0.001), savedAt: inHours(0) } }
    next = usual
    await act(() => router.options.context.queryClient.invalidateQueries())
    await said(/^Đến giờ, bản hẹn giờ đã được đăng. Những gì bạn chưa lưu đã ở đây/)
    await text('Giảm 50%')
    expect(router.state.location.search).toEqual({})
    expect(status()).toBe('Có thay đổi chưa lưu')

    // The version that returns is open next, with nothing unsaved, when the sale is over.
    await press(user, 'Hoàn tác')
    await press(user, 'Mở bản sẽ trở lại')
    await screen.findByRole('heading', { name: 'Bản sẽ trở lại' })
    await text('Ngày thường')
    await type(user, 'Ngày rất thường')
    await press(user, 'Lưu')
    await said('Đã lưu bản sẽ trở lại.')
    expect(api.sent('PATCH').at(-1)).toMatchObject({ running: true })
    now = usual
    await act(() => router.options.context.queryClient.invalidateQueries())
    await said('Hết giờ, trang đã trở lại như trước.')
    await screen.findByRole('heading', { name: /Trang sale/ })
    await text('Ngày thường')
  })

  it('is all there is of a page that nobody has seen', async () => {
    now = {
      ...usual,
      title: 'Trang mới',
      visible: false,
      publishedAt: null,
      blocks: [],
      schedule: waiting,
    }
    const { router } = await openApp('/website/pages')
    await screen.findByText('Hẹn 00:00 09/09/2099')
    await act(() => router.navigate({ to: '/website/pages/$pageId', params: { pageId: 1 } }))
    await text('Giảm 30%')
    await screen.findByRole('heading', { name: /Trang sale/ })
    expect(screen.queryByRole('button', { name: 'Về trang hiện tại' })).toBeNull()
  })

  it('is only shown to staff who cannot change it', async () => {
    api.signedIn = staff(8, 'Vera', 'viewer')
    now = { ...usual, schedule: waiting }
    const user = userEvent.setup()
    await openApp('/website/pages/1')
    expect(
      within(await strip())
        .getAllByRole('button')
        .map(({ textContent }) => textContent),
    ).toEqual(['Mở bản hẹn giờ'])
    await press(user, 'Mở bản hẹn giờ')
    await text('Giảm 30%')
    expect(screen.queryByRole('button', { name: 'Lưu' })).toBeNull()
  })

  it('is not there anymore for an old link', async () => {
    const { router } = await openApp('/website/pages/1?scheduled=true')
    await text('Ngày thường')
    expect(router.state.location.search).toEqual({})
  })
})
