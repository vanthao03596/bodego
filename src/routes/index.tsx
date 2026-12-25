import { createFileRoute, redirect } from '@tanstack/react-router'

import { homeLink } from '../config/navigation'

export const Route = createFileRoute('/')({
  beforeLoad: () => {
    // A copy: `redirect` writes `statusCode` into the object it's given, and the
    // sidebar spreads `homeLink` onto a <Link>, which would pass it to the DOM.
    throw redirect({ ...homeLink })
  },
})
