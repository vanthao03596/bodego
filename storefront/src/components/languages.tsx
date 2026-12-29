import { useLocation } from '@tanstack/react-router'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu'

import { publicPath, publicSearch } from '../lib/addresses'
import { m } from '../paraglide/messages'
import { getLocale, locales } from '../paraglide/runtime'
import { iconLook } from './button'
import { CheckIcon, GlobeIcon } from './icons'

/** This page in each language, for ordinary links: the whole page changes, so it loads again. */
function useLanguages() {
  const { pathname, searchStr } = useLocation()
  return locales.map((language) => ({
    href: publicPath(pathname, language) + publicSearch(searchStr, language),
    hrefLang: language,
    lang: language,
    'aria-current': language === getLocale() || undefined,
    /** What its speakers call it, whatever the page is in. */
    children: m.language({}, { locale: language }),
  }))
}

export function LanguageMenu({ className = '' }: { className?: string }) {
  const languages = useLanguages()
  return (
    <Menu>
      <MenuTrigger aria-label={m.choose_language()} className={`${iconLook} ${className}`}>
        <GlobeIcon />
      </MenuTrigger>
      <MenuContent align="end">
        {languages.map(({ children, ...link }) => (
          <MenuItem
            key={link.lang}
            render={<a {...link} />}
            className="min-h-11 min-w-44 justify-between"
          >
            {children}
            {link['aria-current'] && <CheckIcon width={18} height={18} />}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}

export function LanguageLinks({ className = '' }: { className?: string }) {
  const languages = useLanguages()
  return (
    <nav aria-label={m.choose_language()} className={`flex items-start gap-2.5 ${className}`}>
      <GlobeIcon width={20} height={20} className="mt-3 shrink-0" />
      <ul className="flex flex-wrap gap-x-5">
        {languages.map((link) => (
          <li key={link.lang}>
            <a
              {...link}
              className="flex min-h-11 items-center hover:underline aria-[current]:font-semibold"
            >
              {link.children}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
