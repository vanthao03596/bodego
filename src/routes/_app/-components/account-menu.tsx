import { useMutation } from '@tanstack/react-query'

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from '../../../components/menu'
import { toast } from '../../../components/toaster'
import { Avatar } from '../../../components/ui'
import { auth } from '../../../lib/auth/auth'
import type { SessionUser } from '../../../lib/auth/session'
import { language, languages, t } from '../../../lib/text'
import type { Language } from '../../../lib/text'
import { errorMessage } from '../../../lib/utils'

/** In their own words, for people who can't read the rest of the page. */
const ownNames: Record<Language, string> = { vi: 'Tiếng Việt', en: 'English' }

interface AccountMenuProps {
  user: SessionUser
  /** Only the picture. */
  collapsed: boolean
}

/** Who is signed in, and what they read the panel in. */
export function AccountMenu({ user, collapsed }: AccountMenuProps) {
  const speak = useMutation({ mutationFn: (next: Language) => auth.speak(next) })

  return (
    <Menu>
      <MenuTrigger
        variant="ghost"
        aria-label={t('Tài khoản của {name}', { name: user.name })}
        className={collapsed ? 'px-0.5' : 'min-w-0 flex-1 justify-start gap-2 px-1'}
      >
        <Avatar name={user.name} />
        {!collapsed && <span className="truncate">{user.name}</span>}
      </MenuTrigger>
      <MenuContent>
        <MenuGroup>
          <MenuGroupLabel>{t('Ngôn ngữ')}</MenuGroupLabel>
          <MenuRadioGroup
            value={language}
            onValueChange={(next: Language) =>
              speak.mutate(next, { onError: (error) => toast.error(errorMessage(error)) })
            }
          >
            {languages.map((one) => (
              <MenuRadioItem key={one} value={one} lang={one} closeOnSelect>
                <MenuItemIndicator />
                {ownNames[one]}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
      </MenuContent>
    </Menu>
  )
}
