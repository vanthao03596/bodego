import { z } from 'zod'

import type { Spec } from '../specs/api'
import type { SpecGroup } from './api'

export const templateFormSchema = z.object({
  groups: z
    .array(
      z.object({
        /** The name changes while it's typed, and the place when it's dragged. */
        key: z.string(),
        name: z.string().trim().min(1, 'Nhập tên nhóm.').max(100, 'Nhập tối đa 100 ký tự.'),
        specs: z.array(z.object({ id: z.number(), needed: z.boolean(), highlight: z.boolean() })),
      }),
    )
    .superRefine((groups, context) => {
      for (const [index, { name }] of groups.entries()) {
        if (groups.findIndex((group) => group.name === name) < index) {
          context.addIssue({
            code: 'custom',
            path: [index, 'name'],
            message: 'Đã có nhóm tên này.',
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
 * Templates to start from, with the specs that the shop has at first. The second group is what the
 * label of clothes has to say, which a shop's own website has to show too.
 */

type StarterSpec = readonly [name: string, ...marks: ReadonlyArray<'needed' | 'highlight'>]

const label: ReadonlyArray<StarterSpec> = [
  ['Thành phần', 'needed'],
  ['Hướng dẫn sử dụng và bảo quản', 'needed'],
  ['Cảnh báo'],
  ['Xuất xứ', 'needed'],
  ['Đơn vị chịu trách nhiệm', 'needed'],
  ['Năm sản xuất'],
]

const clothes = (...shape: ReadonlyArray<string>) => ({
  'Chất liệu & Kiểu dáng': [
    ['Chất liệu', 'needed', 'highlight'],
    ['Kiểu dáng', 'highlight'],
    ...shape.map((name) => [name] as const),
  ] satisfies ReadonlyArray<StarterSpec>,
  'Bảo quản & Nhãn hàng': label,
})

const starters: Record<string, Record<string, ReadonlyArray<StarterSpec>>> = {
  Áo: clothes('Kiểu cổ', 'Kiểu tay'),
  Quần: clothes('Kiểu cạp', 'Độ dài'),
  'Váy, đầm': clothes('Kiểu cổ', 'Kiểu tay', 'Độ dài'),
}

/** The starting templates, without the specs that the shop has deleted or renamed. */
export function startersOf(specs: ReadonlyArray<Spec>) {
  const ids = new Map(specs.map(({ id, name }) => [name, id]))
  return Object.entries(starters)
    .map(([name, groups]) => ({
      name,
      groups: Object.entries(groups)
        .map(([group, rows]) => ({
          name: group,
          specs: rows.flatMap(([spec, ...marks]) => {
            const id = ids.get(spec)
            if (id === undefined) return []
            return [
              { id, needed: marks.includes('needed'), highlight: marks.includes('highlight') },
            ]
          }),
        }))
        .filter((group) => group.specs.length > 0),
    }))
    .filter(({ groups }) => groups.length > 0)
}
