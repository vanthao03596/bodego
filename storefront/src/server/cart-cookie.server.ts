import { deleteCookie, getCookie, setCookie } from '@tanstack/react-start/server'
import { z } from 'zod'

const name = 'cart'
/** As long as the API keeps a cart that nobody touches. */
const maxAge = 90 * 24 * 60 * 60

/** Whoever knows a cart's ID can read it, so scripts on the page never see the cookie. */
const options = {
  path: '/',
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: (process.env.SHOP_URL ?? '').startsWith('https://'),
}

export const readCartId = () => z.uuid().safeParse(getCookie(name)).data
export const keepCartId = (id: string) => setCookie(name, id, { ...options, maxAge })
export const forgetCartId = () => deleteCookie(name, options)
