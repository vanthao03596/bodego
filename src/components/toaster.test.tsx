import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Toaster, toast } from './toaster'

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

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
    expect(screen.queryByText('Saved.')).toBeNull()
    expect(screen.queryByText('Failed.')).not.toBeNull()
    advance(3000)
    expect(screen.queryByText('Failed.')).toBeNull()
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
    expect(screen.getAllByText('Saved.')).toHaveLength(1)
    advance(1000)
    expect(screen.queryByText('Saved.')).toBeNull()
  })

  it('shows the same error once', () => {
    act(() => {
      toast.error('Failed.')
      toast.error('Failed.')
    })
    expect(screen.getAllByText('Failed.')).toHaveLength(1)
  })
})
