import { createParts } from '@ui-sdk/react/primitive'

import { board } from './board'

export const parts = createParts(board, {
  root: 'div',
  files: 'div',
  lasso: 'div',
  file: 'div',
  folder: 'span',
})
