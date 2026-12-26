import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import { BusyLabel } from './ui'

it('keeps the name of a button that is busy', () => {
  render(
    <button type="button">
      <BusyLabel busy>Lưu</BusyLabel>
    </button>,
  )
  expect(screen.getByRole('button', { name: 'Lưu' })).toBeTruthy()
})
