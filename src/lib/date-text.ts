import { z } from 'zod'

import { m } from './text'

/** What a `DateField` holds while only a part of the date is typed, for the form to refuse. */
export const halfDate = '?'

/** The schema of a `DateField` in a form: empty, or a whole date. */
export const dateText = () =>
  z.string().refine((text) => text !== halfDate, m.this_date_isnt_complete())
