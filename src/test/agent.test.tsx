import { screen } from '@testing-library/react'
import { createAgent } from '@ui-sdk/react/agent'
import { beforeEach, expect, it } from 'vitest'

import { fakeApi, openApp, staff } from './app'

/*
 * ui-sdk lets an AI agent read and use its parts by name. This keeps the shared
 * fields and dialogs usable that way, and what can't be undone out of its reach.
 */

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

let api: ReturnType<typeof fakeApi>
beforeEach(() => {
  approve = false
  api = fakeApi()
  api.signedIn = staff(7, 'Grace')
})

it('an agent can find every control of a form, and fill it in', async () => {
  await openApp('/users/1/edit')
  await screen.findByRole('textbox', { name: 'Name' })

  const controls = agent
    .snapshot()
    .filter(({ offPage, component }) => !offPage && component !== 'more' && component !== 'closed')
  expect(controls.filter(({ label }) => !label)).toEqual([])
  expect(controls.map(({ label }) => label)).toEqual(
    expect.arrayContaining(['Name', 'Email', 'Role', 'Status', 'Save changes']),
  )

  const filled = await agent.act({
    steps: [
      { ref: 'Name', action: 'setValue', args: ['Ann Marie'] },
      { ref: 'Role', action: 'setValue', args: ['Editor'] },
    ],
  })
  expect(filled).toMatchObject({ ok: true })

  const saved = await agent.act({ steps: [{ ref: 'Save changes', action: 'press' }] })
  expect(saved).toMatchObject({ ok: true })
  await screen.findByRole('heading', { name: 'Ann Marie' })
  expect(api.user).toMatchObject({ name: 'Ann Marie', role: 'editor' })
})

it('an agent needs a person to delete', async () => {
  await openApp('/users/1')
  await screen.findByRole('button', { name: 'Delete' })
  await agent.act({ steps: [{ ref: 'Delete', action: 'press' }] })
  await screen.findByRole('alertdialog', { name: 'Delete Ann Lee?' })
  const confirm = () =>
    agent.act({
      steps: [{ ref: 'Delete Ann Lee?', action: 'press', args: ['Delete person'] }],
    })

  expect((await confirm()).ok).toBe(false)
  expect(api.deleted).toBe(false)

  approve = true
  const allowed = await confirm()
  expect(allowed).toMatchObject({ ok: true })
  await screen.findByText('Deleted Ann Lee.')
  expect(api.deleted).toBe(true)
})
