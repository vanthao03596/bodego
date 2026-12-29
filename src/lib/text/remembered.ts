import { appConfig } from '../../config/app'
import { language, languages } from '.'
import type { Language } from '.'

const KEY = `${appConfig.storagePrefix}.language`

/** What the panel was last read in on this device. The page starts in it, before anyone is known. */
export function rememberedLanguage(): Language | undefined {
  try {
    const kept = localStorage.getItem(KEY)
    return languages.find((one) => one === kept)
  } catch {
    return undefined
  }
}

/** Remembers the language, and loads the page again if it's in another one. Never resolves then. */
export async function readIn(next: Language) {
  try {
    localStorage.setItem(KEY, next)
  } catch {
    return
  }
  if (next === language) return
  window.location.reload()
  await new Promise(() => {})
}

/** The same for what the API says at the start of a page, unless the page tried it in vain. */
export async function startIn(next: Language) {
  if (rememberedLanguage() !== next) await readIn(next)
}
