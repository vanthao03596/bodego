import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { setRequestsFailing, sidebarLink, signIn, toasts, watchFor } from './support'

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const editTab = (page: Page) => page.getByRole('link', { name: 'Edit', exact: true })

const OLDEST_FIRST = '/users?sort=createdAt'

/**
 * Loads the users list (oldest first, so user 5 is the fifth row), then opens
 * that user's edit tab from it, the way someone would. The list stays cached
 * with the user's current name, which is returned.
 */
async function openEditTabFromList(page: Page) {
  await page.goto(OLDEST_FIRST)
  await page.locator('tbody tr').nth(4).getByRole('link').click()
  await expect(page).toHaveURL('/users/5')
  // The URL changes first; the previous page stays until the user has loaded.
  await expect(editTab(page)).toBeVisible()
  const name = await heading(page).innerText()
  await editTab(page).click()
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible()
  return name
}

/** From the user's page after a save: back over the edit tab and the first visit, to the list. */
async function backToList(page: Page) {
  await page.goBack()
  await page.goBack()
  await page.goBack()
  await expect(page).toHaveURL(OLDEST_FIRST)
}

test('a new user opens on their own page and the list counts them', async ({ page }) => {
  await sidebarLink(page, 'Users').click()
  await expect(page.getByText('of 400 users')).toBeVisible()

  await page.getByRole('link', { name: 'New user' }).click()
  await page.getByLabel('Name').fill('Zed Tester')
  await page.getByLabel('Email').fill('zed.tester@example.com')
  await page.getByRole('button', { name: 'Create user' }).click()

  await expect(page).toHaveURL('/users/401')
  await expect(heading(page)).toHaveText('Zed Tester')
  await expect(page).toHaveTitle(/^Zed Tester/)

  // The list was cached with 400 users. It reloads before it shows again.
  const oldCount = await watchFor(page, 'of 400 users')
  await page.goBack()
  await expect(page.getByText('of 401 users')).toBeVisible()
  expect(await oldCount()).toEqual([])
})

test('an edit shows at once, and no page shows the old name afterwards', async ({ page }) => {
  const oldName = await openEditTabFromList(page)

  await page.getByLabel('Name').fill('Renamed Person')
  await page.getByRole('button', { name: 'Save changes' }).click()

  await expect(page).toHaveURL('/users/5')
  await expect(heading(page)).toHaveText('Renamed Person')
  await expect(page.locator('main dd').first()).toHaveText('Renamed Person')
  await expect(page).toHaveTitle(/^Renamed Person/)

  // The list is cached with the old name. It reloads before it shows again.
  const oldNameSeen = await watchFor(page, oldName)
  await backToList(page)
  await expect(page.getByRole('link', { name: 'Renamed Person' })).toBeVisible()
  expect(await oldNameSeen()).toEqual([])
})

test('a deleted user leaves the list, and their page is not found', async ({ page }) => {
  await sidebarLink(page, 'Users').click()
  await expect(page.getByText('of 400 users')).toBeVisible()
  await page.locator('tbody tr').first().getByRole('link').click()
  await expect(editTab(page)).toBeVisible()
  // Names repeat in the seed data; an email belongs to one user.
  const email = await page.locator('main dd').nth(1).innerText()
  const userUrl = page.url()

  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  const oldCount = await watchFor(page, 'of 400 users')
  await page.getByRole('button', { name: 'Delete user' }).click()

  await expect(page).toHaveURL('/users')
  await expect(page.getByText('of 399 users')).toBeVisible()
  expect(await oldCount()).toEqual([])

  const deletedSeen = await watchFor(page, email)
  await page.goBack()
  await expect(page).toHaveURL(userUrl)
  await expect(page.getByRole('heading', { name: 'User not found' })).toBeVisible()
  await expect(page).toHaveTitle(/^User not found/)
  expect(await deletedSeen()).toEqual([])
  await expect(toasts(page)).toHaveCount(0)
})

test('a failed save keeps the form as typed and can be retried', async ({ page }) => {
  const oldName = await openEditTabFromList(page)
  await page.getByLabel('Name').fill('Second Try')

  await setRequestsFailing(page, true)
  await page.getByRole('button', { name: 'Save changes' }).click()

  await expect(page.getByRole('alert')).toContainText("Couldn't save")
  await expect(page).toHaveURL('/users/5/edit')
  await expect(heading(page)).toHaveText(oldName)
  await expect(page.getByLabel('Name')).toHaveValue('Second Try')

  await setRequestsFailing(page, false)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL('/users/5')
  await expect(heading(page)).toHaveText('Second Try')
})

test('when a page cannot reload after a write, it shows cached data and says so', async ({ page }) => {
  const oldName = await openEditTabFromList(page)
  await page.getByLabel('Name').fill('Renamed Person')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL('/users/5')
  await expect(heading(page)).toHaveText('Renamed Person')

  await setRequestsFailing(page, true)
  await backToList(page)

  // No error panel: the list as it was cached, with a warning.
  await expect(page.getByRole('link', { name: oldName })).toBeVisible()
  await expect(toasts(page).first()).toContainText("Couldn't refresh this page")
})
