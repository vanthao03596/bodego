import { act, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Toaster, toast } from './toaster'

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

// The messages are also in a live region, for screen readers.
const shown = () => within(screen.getByRole('list'))

describe('toast', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    render(<Toaster />)
  })
  afterEach(() => {
    act(() => {
      vi.runAllTimers()
    })
    vi.useRealTimers()
  })

  it('dismisses a success after 5 seconds and an error after 8', () => {
    act(() => {
      toast.success('Saved.')
      toast.error('Failed.')
    })
    advance(5000)
    expect(shown().queryByText('Saved.')).toBeNull()
    expect(shown().queryByText('Failed.')).not.toBeNull()
    advance(3000)
    expect(shown().queryByText('Failed.')).toBeNull()
  })

  it('shows a repeated success once, for its full time', () => {
    act(() => {
      toast.success('Saved.')
    })
    advance(4000)
    act(() => {
      toast.success('Saved.')
    })
    advance(4000)
    expect(shown().getAllByText('Saved.')).toHaveLength(1)
    advance(1000)
    expect(shown().queryByText('Saved.')).toBeNull()
  })

  it('shows the same error once', () => {
    act(() => {
      toast.error('Failed.')
      toast.error('Failed.')
    })
    expect(shown().getAllByText('Failed.')).toHaveLength(1)
  })
})
