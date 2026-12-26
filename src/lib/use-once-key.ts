import { useState } from 'react'

/**
 * Money and stock must not move twice. One key for as long as the dialog or page
 * is open: submitting again after a lost answer changes nothing.
 */
export const useOnceKey = () => useState(() => crypto.randomUUID())[0]
