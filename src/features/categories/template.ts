import { z } from 'zod'

import type { Spec } from '../specs/api'
import type { SpecGroup } from './api'
import { m } from '../../lib/text'

export const templateFormSchema = z.object({
  groups: z
    .array(
      z.object({
        /** The name changes while it's typed, and the place when it's dragged. */
        key: z.string(),
        name: z
          .string()
          .trim()
          .min(1, m.categories_enter_name_for_group())
          .max(100, m.enter_up_to_100_characters()),
        specs: z.array(z.object({ id: z.number(), needed: z.boolean(), highlight: z.boolean() })),
      }),
    )
    .superRefine((groups, context) => {
      for (const [index, { name }] of groups.entries()) {
        if (groups.findIndex((group) => group.name === name) < index) {
          context.addIssue({
            code: 'custom',
            path: [index, 'name'],
            message: m.categories_theres_already_group(),
          })
        }
      }
    })
    // A group is only there for what's in it.
    .transform((groups) =>
      groups.filter(({ specs }) => specs.length > 0).map(({ name, specs }) => ({ name, specs })),
    ),
})
export type TemplateForm = z.input<typeof templateFormSchema>
export type GroupForm = TemplateForm['groups'][number]

export const toTemplateForm = (groups: ReadonlyArray<SpecGroup>): TemplateForm => ({
  groups: groups.map((group, index) => ({ key: String(index), ...group })),
})

export const newKey = (groups: ReadonlyArray<GroupForm>) =>
  String(Math.max(-1, ...groups.map(({ key }) => Number(key))) + 1)

/** Adds what isn't there yet, to the group with the same name if there's one. */
export function mergeTemplate(
  groups: ReadonlyArray<GroupForm>,
  added: ReadonlyArray<SpecGroup>,
): Array<GroupForm> {
  const used = new Set(groups.flatMap(({ specs }) => specs.map(({ id }) => id)))
  let result = [...groups]
  for (const { name, specs } of added) {
    const missing = specs.filter(({ id }) => !used.has(id))
    if (missing.length === 0) continue
    result = result.some((group) => group.name === name)
      ? result.map((group) =>
          group.name === name ? { ...group, specs: [...group.specs, ...missing] } : group,
        )
      : [...result, { key: newKey(result), name, specs: missing }]
  }
  return result
}

/*
 * Templates to start from, with the specs that a shop has at first. The second group is what the
 * label of clothes has to say, which a shop's own website has to show too. The names are the shop's
 * data, so they are in its language and not in the one that the staff member reads.
 */

type Marks = Omit<SpecGroup['specs'][number], 'id'>
type Starter = Record<string, Record<string, Marks>>

const plain = { needed: false, highlight: false }
const needed = { needed: true, highlight: false }
const highlight = { needed: false, highlight: true }
const both = { needed: true, highlight: true }

const label = {
  'Thành phần': needed,
  'Hướng dẫn sử dụng và bảo quản': needed,
  'Cảnh báo': plain,
  'Xuất xứ': needed,
  'Đơn vị chịu trách nhiệm': needed,
  'Năm sản xuất': plain,
}
const clothes = (shape: Record<string, Marks>): Starter => ({
  'Chất liệu & Kiểu dáng': { 'Chất liệu': both, 'Kiểu dáng': highlight, ...shape },
  'Bảo quản & Nhãn hàng': label,
})

const englishLabel = {
  Composition: needed,
  'Care instructions': needed,
  Warnings: plain,
  'Country of origin': needed,
  'Responsible company': needed,
  'Year of manufacture': plain,
}
const englishClothes = (shape: Record<string, Marks>): Starter => ({
  'Material & fit': { Material: both, Fit: highlight, ...shape },
  'Care & label': englishLabel,
})

const starters: Record<string, Starter> = {
  Áo: clothes({ 'Kiểu cổ': plain, 'Kiểu tay': plain }),
  Quần: clothes({ 'Kiểu cạp': plain, 'Độ dài': plain }),
  'Váy, đầm': clothes({ 'Kiểu cổ': plain, 'Kiểu tay': plain, 'Độ dài': plain }),
  Tops: englishClothes({ Neckline: plain, Sleeves: plain }),
  Trousers: englishClothes({ Waistband: plain, Length: plain }),
  Dresses: englishClothes({ Neckline: plain, Sleeves: plain, Length: plain }),
}

/** The starting templates, without the specs that the shop has deleted or renamed. */
export function startersOf(specs: ReadonlyArray<Spec>) {
  const ids = new Map(specs.map(({ id, name }) => [name, id]))
  return Object.entries(starters)
    .map(([name, groups]) => ({
      name,
      groups: Object.entries(groups)
        .map(([group, marks]) => ({
          name: group,
          specs: Object.entries(marks).flatMap(([spec, marked]) => {
            const id = ids.get(spec)
            return id === undefined ? [] : [{ id, ...marked }]
          }),
        }))
        .filter((group) => group.specs.length > 0),
    }))
    .filter(({ groups }) => groups.length > 0)
}
