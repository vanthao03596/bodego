import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { sidebarLink, signIn, toasts, watchFor } from './support'

/*
 * A project refers to a user (its owner), so these tests cover what one
 * resource's writes do to another resource's pages.
 */

// Names of their own, so no seeded record matches. "AAA" sorts the project first in the list.
const OWNER = 'Olive Owner'
const PROJECT = 'AAA Test Project'
const OWNER_URL = '/users/401'
const PROJECT_URL = '/projects/49'

const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const projectRow = (page: Page) => page.getByRole('row', { name: new RegExp(PROJECT) })
const projectsCard = (page: Page) => page.locator('section', { hasText: 'Projects' }).last()

/**
 * Creates an admin and a project they own, then opens the projects list.
 * Afterwards the list, the project's page and the owner's page are all cached.
 */
async function createOwnedProject(page: Page) {
  await sidebarLink(page, 'Users').click()
  await page.getByRole('link', { name: 'New user' }).click()
  await page.getByLabel('Name').fill(OWNER)
  await page.getByLabel('Email').fill('olive.owner@example.com')
  await page.getByLabel('Role').selectOption({ label: 'Admin' })
  await page.getByRole('button', { name: 'Create user' }).click()
  await expect(page).toHaveURL(OWNER_URL)
  await expect(heading(page)).toHaveText(OWNER)
  await expect(projectsCard(page)).toContainText('Owns no projects.')

  await sidebarLink(page, 'Projects').click()
  await page.getByRole('link', { name: 'New project' }).click()
  await page.getByLabel('Name').fill(PROJECT)
  // The owner field offers the admin created a moment ago.
  await page.getByLabel('Owner').selectOption({ label: OWNER })
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page).toHaveURL(PROJECT_URL)
  await expect(heading(page)).toHaveText(PROJECT)
  await expect(page.getByText(`Owned by ${OWNER}`)).toBeVisible()

  await sidebarLink(page, 'Projects').click()
  await expect(projectRow(page)).toContainText(OWNER)
}

test.beforeEach(async ({ page }) => {
  await signIn(page)
  await createOwnedProject(page)
})

test("a project shows on its owner's page", async ({ page }) => {
  await projectRow(page).getByRole('link', { name: OWNER }).click()

  await expect(page).toHaveURL(OWNER_URL)
  await expect(projectsCard(page).getByRole('link', { name: PROJECT })).toBeVisible()
})

test('renaming a user renames the owner on projects, and no page shows the old name', async ({ page }) => {
  await projectRow(page).getByRole('link', { name: OWNER }).click()
  await page.getByRole('link', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Name').fill('Olivia Renamed')
  await page.getByRole('button', { name: 'Save changes' }).click()
  // The header shows the saved name a moment before the page leaves the edit tab.
  await expect(page).toHaveURL(OWNER_URL)
  await expect(heading(page)).toHaveText('Olivia Renamed')

  // The projects list and the project's page are cached with the old owner name.
  const oldNameSeen = await watchFor(page, OWNER)
  await page.goBack()
  await page.goBack()
  await page.goBack()
  await expect(page).toHaveURL('/projects')
  await expect(projectRow(page)).toContainText('Olivia Renamed')

  await projectRow(page).getByRole('link', { name: PROJECT }).click()
  await expect(page.getByText('Owned by Olivia Renamed')).toBeVisible()
  expect(await oldNameSeen()).toEqual([])
})

test('deleting a user leaves their projects unassigned', async ({ page }) => {
  await projectRow(page).getByRole('link', { name: OWNER }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Delete user' }).click()
  await expect(heading(page)).toHaveText('Users')

  const ownerSeen = await watchFor(page, OWNER)
  await sidebarLink(page, 'Projects').click()
  await expect(projectRow(page)).toContainText('Unassigned')

  await projectRow(page).getByRole('link', { name: PROJECT }).click()
  await expect(page).toHaveURL(PROJECT_URL)
  await expect(page.getByText('Unassigned').first()).toBeVisible()
  expect(await ownerSeen()).toEqual([])
  await expect(toasts(page)).toHaveCount(0)
})

test("reassigning a project takes it off the previous owner's page", async ({ page }) => {
  // Cache the owner's page with the project on it, then open the project from there.
  await projectRow(page).getByRole('link', { name: OWNER }).click()
  await projectsCard(page).getByRole('link', { name: PROJECT }).click()
  // Both pages have an Edit tab: wait for the project's.
  await expect(heading(page)).toHaveText(PROJECT)
  await page.getByRole('link', { name: 'Edit', exact: true }).click()

  const owner = page.getByLabel('Owner')
  await expect(owner).toHaveValue('401')
  const other = owner.locator('option:not([value=""]):not([value="401"])').first()
  const otherName = (await other.innerText()).trim()
  await owner.selectOption({ label: otherName })
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page).toHaveURL(PROJECT_URL)
  await expect(page.getByText(`Owned by ${otherName}`)).toBeVisible()

  const projectSeen = await watchFor(page, PROJECT)
  await page.goBack()
  await page.goBack()
  await page.goBack()
  await expect(heading(page)).toHaveText(OWNER)
  await expect(projectsCard(page)).toContainText('Owns no projects.')
  // The project's own pages show its name; the previous owner's page must not.
  expect(await projectSeen()).toEqual([PROJECT])
})

test('a deleted project leaves the list, and its page is not found', async ({ page }) => {
  await projectRow(page).getByRole('link', { name: PROJECT }).click()
  await expect(page).toHaveURL(PROJECT_URL)
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('button', { name: 'Delete project' }).click()
  await expect(page).toHaveURL('/projects')
  await expect(page.getByText('of 48 projects')).toBeVisible()

  const deletedSeen = await watchFor(page, PROJECT)
  await page.goBack()
  await expect(page).toHaveURL(PROJECT_URL)
  await expect(page.getByRole('heading', { name: 'Project not found' })).toBeVisible()
  await expect(page).toHaveTitle(/^Project not found/)
  expect(await deletedSeen()).toEqual([])
  await expect(toasts(page)).toHaveCount(0)
})
