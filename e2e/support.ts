import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'

/** Signs in through the login page; the mock API accepts any email and password. */
export async function signIn(page: Page) {
  // A shorter mock latency than the default keeps the suite quick. Requests
  // still take long enough that a page showing outdated data would be caught.
  await page.addInitScript(() => {
    localStorage.setItem('admin.mock-network', JSON.stringify({ latency: 150, failureRate: 0 }))
  })
  await page.goto('/login')
  await page.getByLabel('Email').fill('tester@example.com')
  await page.getByLabel('Password').fill('secret123')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL('/dashboard')
}

/** A sidebar link. Navigating this way keeps the app (and its cache) loaded. */
export const sidebarLink = (page: Page, name: 'Dashboard' | 'Users' | 'Projects') =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true })

/** Makes every mock API request fail, or work again, from the Mock API menu. */
export async function setRequestsFailing(page: Page, failing: boolean) {
  await page.getByRole('button', { name: 'Mock API' }).click()
  await page.getByLabel('Failures').selectOption({ label: failing ? 'Every request' : 'Never' })
  await page.keyboard.press('Escape')
}

export const toasts = (page: Page) => page.getByRole('region', { name: 'Notifications' }).locator('p')

const SIGHTINGS = '__sightings'

/**
 * Starts watching the page for `text`. The returned function resolves with the
 * heading of every page that showed `text` in its main area, checked on each
 * DOM change. This is how a test proves that a page never showed an outdated
 * value, not even for an instant before fresh data arrived:
 *
 *   const sightings = await watchFor(page, oldName)
 *   await sidebarLink(page, 'Users').click()
 *   ...
 *   expect(await sightings()).toEqual([])
 *
 * Pages are told apart by their `<h1>`, not the URL: a navigation changes the
 * URL first and keeps the previous page on screen until the next one loaded.
 */
export async function watchFor(page: Page, text: string) {
  await page.evaluate(
    ([needle, key]) => {
      const headings: Array<string> = []
      const sample = () => {
        const main = document.querySelector('main')
        if (main?.innerText.includes(needle)) headings.push(main.querySelector('h1')?.innerText ?? '')
      }
      new MutationObserver(sample).observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      })
      sample()
      Reflect.set(window, key, headings)
    },
    [text, SIGHTINGS],
  )

  return async () => {
    const headings: unknown = await page.evaluate((key) => Reflect.get(window, key), SIGHTINGS)
    if (!Array.isArray(headings)) throw new Error('watchFor: the page was reloaded, so the record is gone.')
    return [...new Set(headings.map(String))]
  }
}
