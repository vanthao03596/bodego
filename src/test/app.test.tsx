import { act, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import { SESSION_KEY, changeSessionInAnotherTab, fakeApi, openApp, sessionFor } from './app'

const grace = sessionFor(7, 'Grace')
const linus = sessionFor(8, 'Linus')

const button = (name: string) => screen.findByRole('button', { name })
const nameField = () => screen.findByRole<HTMLInputElement>('textbox', { name: 'Name' })
const roleField = () => screen.findByRole<HTMLSelectElement>('combobox', { name: 'Role' })
const signInHeading = () => screen.findByRole('heading', { name: 'Sign in' })

let api: ReturnType<typeof fakeApi>
beforeEach(() => {
  api = fakeApi()
})

describe('editing while someone else changes the record', () => {
  it('shows their change in untouched fields, without marking the form as edited', async () => {
    const { queryClient } = await openApp('/users/1/edit', grace)
    expect((await roleField()).value).toBe('viewer')

    api.user.role = 'editor'
    await act(() => queryClient.invalidateQueries())

    await waitFor(async () => expect((await roleField()).value).toBe('editor'))
    expect(await button('Save changes')).toHaveProperty('disabled', true)
  })

  it('saves only the edited fields', async () => {
    const user = userEvent.setup()
    await openApp('/users/1/edit', grace)
    const name = await nameField()
    await user.clear(name)
    await user.type(name, 'Ann Marie Lee')

    api.user.role = 'admin' // after this form loaded, and never refetched by it
    await user.click(await button('Save changes'))

    await screen.findByRole('heading', { name: 'Ann Marie Lee' })
    expect(api.requests.find((request) => request.method === 'PATCH')?.body).toEqual({
      name: 'Ann Marie Lee',
    })
    expect(api.user.role).toBe('admin')
  })
})

describe('success messages', () => {
  const notifications = () => screen.getByRole('region', { name: 'Notifications' })

  it('confirms a new user', async () => {
    const user = userEvent.setup()
    await openApp('/users/new', grace)
    await user.type(await nameField(), 'Bea Kim')
    await user.type(screen.getByRole('textbox', { name: 'Email' }), 'bea@example.com')
    await user.click(await button('Create user'))

    await screen.findByRole('heading', { name: 'Bea Kim' })
    expect(notifications().textContent).toBe('Created Bea Kim.')
  })

  it('confirms saved changes, with the new name', async () => {
    const user = userEvent.setup()
    await openApp('/users/1/edit', grace)
    await user.type(await nameField(), ' Jr')
    await user.click(await button('Save changes'))

    await screen.findByRole('heading', { name: 'Ann Lee Jr' })
    expect(notifications().textContent).toBe('Saved changes to Ann Lee Jr.')
  })

  it('confirms a delete, once the dialog is gone', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/users/1', grace)
    await user.click(await button('Delete'))
    await user.click(await button('Delete user'))

    await screen.findByText('Deleted Ann Lee.')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(router.state.location.pathname).toBe('/users')
  })
})

describe('a save the API rejects', () => {
  it('shows and focuses the field, and can be corrected', async () => {
    const user = userEvent.setup()
    api.takenEmails.add('taken@example.com')
    await openApp('/users/1/edit', grace)
    const email = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Email' })
    await user.clear(email)
    await user.type(email, 'taken@example.com')
    await user.click(await button('Save changes'))

    await screen.findByText('Already in use.')
    expect(screen.queryByText(/^Saved changes/)).toBeNull()
    expect(document.activeElement).toBe(email)

    await user.clear(email)
    await user.type(email, 'free@example.com')
    expect(screen.queryByText('Already in use.')).toBeNull()
    await user.click(await button('Save changes'))
    await screen.findByText('free@example.com', { selector: 'p' })
  })
})

describe('signing out', () => {
  it('ends the session and shows the login page', async () => {
    const user = userEvent.setup()
    const { router, queryClient } = await openApp('/users', grace)
    await screen.findByRole('link', { name: 'Ann Lee' })

    await user.click(await button('Sign out'))

    await signInHeading()
    expect(router.state.location.href).toBe('/login')
    expect(localStorage.getItem(SESSION_KEY)).toBeNull()
    expect(queryClient.getQueryCache().getAll()).toEqual([])
  })

  it('keeps the session when the user chooses to keep editing', async () => {
    const user = userEvent.setup()
    await openApp('/users/1/edit', grace)
    await user.type(await nameField(), ' Jr')

    await user.click(await button('Sign out'))
    await user.click(await button('Keep editing'))

    expect(localStorage.getItem(SESSION_KEY)).not.toBeNull()
    expect((await nameField()).value).toBe('Ann Lee Jr')
    await user.click(await button('Save changes'))
    await screen.findByRole('heading', { name: 'Ann Lee Jr' })
  })

  it('signs out when the user discards the edits', async () => {
    const user = userEvent.setup()
    await openApp('/users/1/edit', grace)
    await user.type(await nameField(), ' Jr')

    await user.click(await button('Sign out'))
    await user.click(await button('Discard changes'))

    await signInHeading()
    expect(localStorage.getItem(SESSION_KEY)).toBeNull()
  })
})

describe('signing in', () => {
  it('returns to the page that was asked for', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/users/1', null)
    await user.type(await screen.findByLabelText('Email'), 'grace@example.com')
    await user.type(screen.getByLabelText('Password'), 'secret')
    await user.click(await button('Sign in'))

    await screen.findByRole('heading', { name: 'Ann Lee' })
    expect(router.state.location.href).toBe('/users/1')
  })
})

describe('an expired session', () => {
  it.each(['/users', '/users/1'])(
    'goes to the login page from %s and remembers it',
    async (path) => {
      api.revoked.add(grace.token)
      const { router } = await openApp(path, grace)

      await signInHeading()
      expect(router.state.location.search).toEqual({ redirect: path })
      expect(localStorage.getItem(SESSION_KEY)).toBeNull()
    },
  )

  it('goes to the login page when a background refresh is rejected', async () => {
    const { queryClient } = await openApp('/users/1', grace)
    await screen.findByRole('heading', { name: 'Ann Lee' })

    api.revoked.add(grace.token)
    act(() => void queryClient.invalidateQueries())

    await signInHeading()
    expect(localStorage.getItem(SESSION_KEY)).toBeNull()
  })
})

describe('another tab', () => {
  it('signing out signs this one out', async () => {
    const { router } = await openApp('/users', grace)
    await screen.findByRole('link', { name: 'Ann Lee' })

    act(() => changeSessionInAnotherTab(null))

    await signInHeading()
    expect(router.state.location.search).toEqual({ redirect: '/users' })
  })

  it('signing in signs this one in', async () => {
    const { router } = await openApp('/login?redirect=/users/1', null)
    await signInHeading()

    act(() => changeSessionInAnotherTab(grace))

    await screen.findByRole('heading', { name: 'Ann Lee' })
    expect(router.state.location.href).toBe('/users/1')
  })

  it('signing in as someone else starts over with their token', async () => {
    const user = userEvent.setup()
    await openApp('/users/1/edit', grace)
    await user.type(await nameField(), ' Jr')
    api.requests.length = 0

    act(() => changeSessionInAnotherTab(linus))

    await screen.findByText('Linus')
    await waitFor(async () => expect((await nameField()).value).toBe('Ann Lee'))
    expect(new Set(api.requests.map((request) => request.token))).toEqual(new Set([linus.token]))
  })

  it('renewing the token of the same user leaves the page alone', async () => {
    const user = userEvent.setup()
    await openApp('/users/1/edit', grace)
    await user.type(await nameField(), ' Jr')

    act(() => changeSessionInAnotherTab({ ...grace, token: 'renewed' }))

    expect((await nameField()).value).toBe('Ann Lee Jr')
    await user.click(await button('Save changes'))
    await screen.findByRole('heading', { name: 'Ann Lee Jr' })
    expect(api.requests.find((request) => request.method === 'PATCH')?.token).toBe('renewed')
  })
})

describe('search', () => {
  it('follows Back while the search box has focus', async () => {
    const user = userEvent.setup()
    const { router } = await openApp('/users?q=ann', grace)
    const box = await screen.findByRole<HTMLInputElement>('searchbox', { name: 'Search' })
    await user.selectOptions(await roleField(), 'viewer')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ role: 'viewer' }))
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
