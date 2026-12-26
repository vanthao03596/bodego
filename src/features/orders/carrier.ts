import { appConfig } from '../../config/app'

const KEY = `${appConfig.storagePrefix}.carrier`

/** Who took the last parcel that was shipped from this browser: usually the next one too. */
export const lastCarrier = () => localStorage.getItem(KEY) ?? ''

export function rememberCarrier(carrier: string) {
  if (carrier) localStorage.setItem(KEY, carrier)
}
