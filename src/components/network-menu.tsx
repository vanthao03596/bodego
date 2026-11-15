import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useId, useState, useSyncExternalStore } from 'react'

import { network } from '../mocks/network'
import { Button } from './button'
import { SelectField } from './form-fields'
import { NetworkIcon, RefreshIcon } from './icons'
import { buttonStyles } from './styles'
import { Spinner } from './ui'

const latencyOptions = [
  { value: 0, label: 'Instant' },
  { value: 400, label: 'Fast (about 0.4 s)' },
  { value: 1500, label: 'Slow (about 1.5 s)' },
  { value: 3000, label: 'Very slow (about 3 s)' },
]

const failureOptions = [
  { value: 0, label: 'Never' },
  { value: 0.25, label: '1 in 4 requests' },
  { value: 1, label: 'Every request' },
]

/** Developer controls for the mock API: latency and failure injection. Only shown in mock mode. */
export function NetworkMenu() {
  const settings = useSyncExternalStore(network.subscribe, network.getSettings)
  const queryClient = useQueryClient()
  const router = useRouter()
  const panelId = useId()
  const [reloading, setReloading] = useState(false)
  const degraded = settings.latency > 400 || settings.failureRate > 0

  const reload = async () => {
    setReloading(true)
    try {
      // Refetches the queries on screen, then re-runs the loaders so a route
      // whose loader failed (and so has nothing on screen) loads again too.
      await queryClient.invalidateQueries()
      await router.invalidate()
    } finally {
      setReloading(false)
    }
  }

  return (
    <>
      <button
        type="button"
        popoverTarget={panelId}
        className={buttonStyles({ variant: 'ghost', size: 'sm' })}
      >
        <NetworkIcon />
        <span className="hidden sm:inline">Mock API</span>
        {degraded && (
          <span className="size-2 rounded-full bg-amber-500">
            <span className="sr-only">(simulation active)</span>
          </span>
        )}
      </button>
      <div
        id={panelId}
        popover="auto"
        className="inset-auto top-16 right-4 m-0 w-72 rounded-lg border border-gray-200 bg-white p-4 text-gray-900 shadow-lg dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
      >
        <h2 className="text-sm font-semibold">Mock API network</h2>
        <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
          Applies to every mock API call. Slow responses show pending boundaries; failures show
          error boundaries.
        </p>
        <div className="mt-4 grid gap-3">
          <SelectField
            label="Latency"
            value={settings.latency}
            onChange={(event) =>
              network.setSettings({ ...settings, latency: Number(event.target.value) })
            }
          >
            {latencyOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Failures"
            value={settings.failureRate}
            onChange={(event) =>
              network.setSettings({ ...settings, failureRate: Number(event.target.value) })
            }
          >
            {failureOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectField>
          <Button size="sm" onClick={reload} disabled={reloading}>
            {reloading ? <Spinner className="size-3.5" /> : <RefreshIcon className="size-3.5" />}
            Reload this page's data
          </Button>
        </div>
      </div>
    </>
  )
}
