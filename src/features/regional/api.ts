import { mutationOptions, queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { isOutdated } from '../../lib/crud/seen'
import { applyRegion, dateFormats, timeFormats } from '../../lib/region'
import type { DateFormat, Region, TimeFormat } from '../../lib/region'

export const regionSchema = z.object({
  timezone: z.string(),
  dateFormat: z.enum(dateFormats),
  timeFormat: z.enum(timeFormats),
}) satisfies z.ZodType<Region>

export const dateFormatLabels: Record<DateFormat, string> = {
  'dd/MM/yyyy': '28/12/2026',
  'dd-MM-yyyy': '28-12-2026',
  'yyyy-MM-dd': '2026-12-28',
}
export const timeFormatLabels: Record<TimeFormat, string> = {
  '24h': '14:30',
  '12h': '2:30 CH',
}

/** A city or two for every time that a clock can show, by names that everyone's software knows. */
const zones: Record<string, string> = {
  'Pacific/Honolulu': 'Hawaii',
  'America/Anchorage': 'Alaska',
  'America/Los_Angeles': 'Los Angeles, San Francisco, Seattle',
  'America/Phoenix': 'Arizona',
  'America/Denver': 'Denver',
  'America/Chicago': 'Chicago, Houston, Dallas',
  'America/New_York': 'New York, Washington, Toronto',
  'America/Halifax': 'Halifax',
  'America/St_Johns': 'Newfoundland',
  'America/Sao_Paulo': 'São Paulo, Rio de Janeiro',
  'Atlantic/Azores': 'Azores',
  UTC: 'Giờ quốc tế (UTC)',
  'Europe/London': 'London, Dublin',
  'Europe/Paris': 'Paris, Berlin, Praha, Warszawa',
  'Europe/Athens': 'Athens, Helsinki, Kyiv',
  'Africa/Cairo': 'Cairo',
  'Europe/Moscow': 'Moskva, Istanbul',
  'Asia/Tehran': 'Tehran',
  'Asia/Dubai': 'Dubai, Abu Dhabi',
  'Asia/Kabul': 'Kabul',
  'Asia/Karachi': 'Karachi, Tashkent',
  'Asia/Kolkata': 'New Delhi, Mumbai',
  'Asia/Kathmandu': 'Kathmandu',
  'Asia/Dhaka': 'Dhaka',
  'Asia/Yangon': 'Yangon',
  'Asia/Ho_Chi_Minh': 'Hà Nội, TP. Hồ Chí Minh',
  'Asia/Bangkok': 'Bangkok, Phnom Penh, Viêng Chăn',
  'Asia/Jakarta': 'Jakarta',
  'Asia/Singapore': 'Singapore, Kuala Lumpur, Manila',
  'Asia/Shanghai': 'Bắc Kinh, Thượng Hải, Hồng Kông',
  'Asia/Taipei': 'Đài Bắc',
  'Australia/Perth': 'Perth',
  'Asia/Seoul': 'Seoul',
  'Asia/Tokyo': 'Tokyo, Osaka',
  'Australia/Darwin': 'Darwin',
  'Australia/Adelaide': 'Adelaide',
  'Australia/Brisbane': 'Brisbane',
  'Australia/Sydney': 'Sydney, Melbourne',
  'Pacific/Noumea': 'Nouméa',
  'Pacific/Auckland': 'Auckland',
  'Pacific/Apia': 'Apia',
}

/** "GMT+7". It changes with the season in some places. */
const offset = (timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(new Date())
    .find(({ type }) => type === 'timeZoneName')?.value ?? ''

/** The choices, and the one in use if it came from elsewhere. */
export const zoneOptions = (inUse: string) =>
  [...new Set([...Object.keys(zones), inUse])].map((value) => ({
    value,
    label: `(${offset(value)}) ${zones[value] ?? value}`,
  }))

export const regionQuery = queryOptions({
  queryKey: ['regional-settings'],
  queryFn: ({ signal }) => http.get('/regional-settings', regionSchema, { signal }),
})

/** `seen` is what the settings were when the form was opened. */
export const saveRegion = mutationOptions({
  mutationFn: (body: Partial<Region> & { seen?: Record<string, unknown> }) =>
    http.patch('/regional-settings', regionSchema, { body }),
  onSuccess: async (saved, _body, _onMutateResult, { client }) => {
    await client.cancelQueries({ queryKey: regionQuery.queryKey })
    // Its own page shows no other times, so it needn't wait for the next one.
    applyRegion(saved)
    // Reports count other days with it.
    await client.invalidateQueries()
    client.setQueryData(regionQuery.queryKey, saved)
  },
  onError: (error, _body, _onMutateResult, { client }) =>
    isOutdated(error) ? client.invalidateQueries(regionQuery) : undefined,
})
