import { z } from 'zod'

import { t } from './text'

/** What a `DateField` holds while only a part of the date is typed, for the form to refuse. */
export const halfDate = '?'

/** The schema of a `DateField` in a form: empty, or a whole date. */
export const dateText = () =>
  z.string().refine((text) => text !== halfDate, t('Ngày này chưa nhập đủ.'))
