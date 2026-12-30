import { act, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import {
  SESSION_KEY,
  button,
  changeSessionInAnotherTab,
  choose,
  fakeApi,
  openApp,
  page,
  staff,
} from './app'

const grace = staff(7, 'Grace')
const linus = staff(8, 'Linus')

const nameField = () => screen.findByRole<HTMLInputElement>('textbox', { name: 'Tên' })
const roleField = () => screen.findByRole('combobox', { name: 'Vai trò' })
const signInHeading = () => screen.findByRole('heading', { name: 'Đăng nhập' })

let api: ReturnType<typeof fakeApi>
beforeEach(() => {
  api = fakeApi()
  api.signedIn = grace
})

describe('editing while someone else changes the record', () => {
  it('shows their change in untouched fields, without marking the form as edited', async () => {
    const { queryClient } = await openApp('/users/1/edit')
    expect((await roleField()).textContent).toBe('Người xem')

    api.user.roleId = 2
    await act(() => queryClient.invalidateQueries())

    await waitFor(async () => expect((await roleField()).textContent).toBe('Biên tập viên'))
    expect(await button('Lưu thay đổi')).toHaveProperty('disabled', true)
  })

  it('saves only the edited fields', async () => {
    const user = userEvent.setup()
    await openApp('/users/1/edit')
    const name = await nameField()
    await user.clear(name)
    await user.type(name, 'Ann Marie Lee')

    api.user.roleId = 1 // after this form loaded, and never refetched by it
    await user.click(await button('Lưu thay đổi'))

    await screen.findByRole('heading', { name: 'Ann Marie Lee' })
    expect(api.sent('PATCH')[0]).toEqual({
      name: 'Ann Marie Lee',
    })
    expect(api.user.roleId).toBe(1)
  })
})

describe('success messages', () => {
  const notifications = () => screen.getByRole('region', { name: 'Thông báo' })

  it('confirms a new user', async () => {
    const user = userEvent.setup()
    await openApp('/users/new')
    await user.type(await nameField(), 'Bea Kim')
    await user.type(screen.getByRole('textbox', { name: 'Email' }), 'bea@example.com')
    await user.click(await button('Thêm nhân viên'))
    await screen.findByText('Chọn vai trò.')
    await choose(user, await roleField(), 'Người xem')
    await user.click(await button('Thêm nhân viên'))

    await screen.findByRole('heading', { name: 'Bea Kim' })
    expect(notifications().textContent).toBe('Đã thêm Bea Kim.')
  })

  it('confirms saved changes, with the new name', async () => {
    const user = userEvent.setup()
    await openApp('/users/1/edit')
    await user.type(await nameField(), ' Jr')
    await user.click(await button('Lưu thay đổi'))

    await screen.findByRole('heading', { name: 'Ann Lee Jr' })
    expect(notifications().textContent).toBe('Đã lưu thay đổi cho Ann Lee Jr.')
  })

  it('confirms a delete, once the dialog is gone', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/users/1')
    await user.click(await button('Xóa'))
    const dialog = within(await screen.findByRole('alertdialog'))
    await user.click(dialog.getByRole('button', { name: 'Xóa' }))

    await screen.findByText('Đã xóa Ann Lee.')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(router.state.location.pathname).toBe('/users')
  })
})

describe('a save the API rejects', () => {
  it('shows and focuses the field, and can be corrected', async () => {
    const user = userEvent.setup()
    api.takenEmails.add('taken@example.com')
    await openApp('/users/1/edit')
    const email = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Email' })
    await user.clear(email)
    await user.type(email, 'taken@example.com')
    await user.click(await button('Lưu thay đổi'))

    await screen.findByText('Already in use.')
    expect(screen.queryByText(/^Đã lưu thay đổi/)).toBeNull()
    expect(document.activeElement).toBe(email)

    await user.clear(email)
    await user.type(email, 'free@example.com')
    expect(screen.queryByText('Already in use.')).toBeNull()
    await user.click(await button('Lưu thay đổi'))
    await screen.findByText('free@example.com', { selector: 'p' })
  })
})

describe('signing out', () => {
  it('ends the session and shows the login page', async () => {
    const user = userEvent.setup()
    const { router, queryClient } = await openApp('/users')
    await screen.findByRole('link', { name: 'Ann Lee' })

    await user.click(await button('Đăng xuất'))

    await signInHeading()
    expect(router.state.location.href).toBe('/login')
    expect(localStorage.getItem(SESSION_KEY)).toBe('signed-out')
    expect(queryClient.getQueryCache().getAll()).toEqual([])
  })

  it('keeps the session when the user chooses to keep editing', async () => {
    const user = userEvent.setup()
    await openApp('/users/1/edit')
    await user.type(await nameField(), ' Jr')

    await user.click(await button('Đăng xuất'))
    await user.click(await button('Sửa tiếp'))

    expect(localStorage.getItem(SESSION_KEY)).not.toBeNull()
    expect((await nameField()).value).toBe('Ann Lee Jr')
    await user.click(await button('Lưu thay đổi'))
    await screen.findByRole('heading', { name: 'Ann Lee Jr' })
  })

  it('signs out when the user discards the edits', async () => {
    const user = userEvent.setup()
    await openApp('/users/1/edit')
    await user.type(await nameField(), ' Jr')

    await user.click(await button('Đăng xuất'))
    await user.click(await button('Bỏ thay đổi'))

    await signInHeading()
    expect(localStorage.getItem(SESSION_KEY)).toBe('signed-out')
  })
})

describe('signing in', () => {
  it('goes through the API, which returns to the page that was asked for', async () => {
    api.signedIn = null
    await openApp('/users/1?from=mail')

    const link = await screen.findByRole<HTMLAnchorElement>('link', { name: 'Tiếp tục đăng nhập' })
    const { pathname, searchParams } = new URL(link.href)
    expect(pathname).toBe('/auth/login')
    expect(searchParams.get('redirect')).toBe('/users/1?from=mail')
  })

  it('says why someone without access was sent back', async () => {
    api.signedIn = null
    await openApp('/login?error=no_access')
    expect(await screen.findByText(/chưa có quyền truy cập/)).toBeTruthy()
  })
})

describe('roles', () => {
  it("don't show a viewer what they can't do", async () => {
    api.signedIn = staff(9, 'Vera', 'viewer')
    api.on['GET /v1/locations'] = () => page([{ id: 1, name: 'Shop', priority: 0, pickup: true }])
    await openApp('/locations')

    await screen.findByRole('heading', { name: 'Địa điểm' })
    expect(screen.queryByRole('link', { name: 'Nhân viên' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Thêm địa điểm/ })).toBeNull()
  })
})

describe('an expired session', () => {
  it('goes to the login page when a background refresh is rejected', async () => {
    const { queryClient } = await openApp('/users/1')
    await screen.findByRole('heading', { name: 'Ann Lee' })

    api.signedIn = null
    act(() => void queryClient.invalidateQueries())

    await signInHeading()
    expect(localStorage.getItem(SESSION_KEY)).toBeNull()
  })

  const endWhileSaving = async () => {
    const user = userEvent.setup()
    const app = await openApp('/users/1/edit')
    await user.type(await nameField(), ' Jr')
    api.signedIn = null
    await user.click(await button('Lưu thay đổi'))
    return { user, app, dialog: await screen.findByRole('alertdialog', { name: /đã hết/ }) }
  }

  it('leaves unsaved changes on the page, to save after signing in beside it', async () => {
    const { user, dialog } = await endWhileSaving()
    // The API's own words are for programs.
    expect(document.body.textContent).not.toContain('sign in first')
    const link = within(dialog).getByRole<HTMLAnchorElement>('link', { name: /^Đăng nhập lại/ })
    expect(new URL(link.href).searchParams.get('redirect')).toBe('/signed-in')
    expect(link.target).toBe('_blank')
    await user.keyboard('{Escape}') // Nothing else can be done here meanwhile.
    screen.getByRole('alertdialog')

    act(() => changeSessionInAnotherTab(api, grace))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect((await nameField()).value).toBe('Ann Lee Jr')
    await user.click(await button('Lưu thay đổi'))
    await screen.findByRole('heading', { name: 'Ann Lee Jr' })
  })

  it('lets go of unsaved changes that nobody wants', async () => {
    const { user, app } = await endWhileSaving()
    await user.click(await button('Bỏ thay đổi'))
    await signInHeading()
    expect(app.router.state.location.search).toEqual({ redirect: '/users/1/edit' })
  })

  it('leaves them there too when another tab finds out first', async () => {
    const user = userEvent.setup()
    await openApp('/users/1/edit')
    await user.type(await nameField(), ' Jr')
    api.signedIn = null
    localStorage.removeItem(SESSION_KEY)
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: SESSION_KEY })))
    await screen.findByRole('alertdialog', { name: /đã hết/ })
    expect((await nameField()).value).toBe('Ann Lee Jr')
  })
})

describe('another tab', () => {
  it('signing out signs this one out', async () => {
    const { router } = await openApp('/users')
    await screen.findByRole('link', { name: 'Ann Lee' })

    act(() => changeSessionInAnotherTab(api, null))

    await signInHeading()
    expect(router.state.location.search).toEqual({ redirect: '/users' })
  })

  it('signing out leaves nothing here, not even unsaved changes', async () => {
    const user = userEvent.setup()
    await openApp('/users/1/edit')
    await user.type(await nameField(), ' Jr')
    act(() => changeSessionInAnotherTab(api, null))
    await signInHeading()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('signing in signs this one in', async () => {
    api.signedIn = null
    const { router } = await openApp('/login?redirect=/users/1')
    await signInHeading()

    act(() => changeSessionInAnotherTab(api, grace))

    await screen.findByRole('heading', { name: 'Ann Lee' })
    expect(router.state.location.href).toBe('/users/1')
  })

  it('signing in as someone else starts over', async () => {
    const user = userEvent.setup()
    await openApp('/users/1/edit')
    await user.type(await nameField(), ' Jr')

    act(() => changeSessionInAnotherTab(api, linus))

    await screen.findByText('Linus')
    await waitFor(async () => expect((await nameField()).value).toBe('Ann Lee'))
  })
})

describe('search', () => {
  it('follows Back while the search box has focus', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/users?q=ann')
    const box = await screen.findByRole<HTMLInputElement>('searchbox', { name: 'Tìm kiếm' })
    await choose(user, await roleField(), 'Người xem')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ roleId: 3 }))
    await user.clear(box)
    await user.type(box, 'bob')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ q: 'bob' }))
    expect(document.activeElement).toBe(box)

    act(() => router.history.back())

    await waitFor(() => expect(box.value).toBe('ann'))
    // Longer than the typing pause, after which the old text used to come back.
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)))
    expect(router.state.location.search).toMatchObject({ q: 'ann' })
  })
})
