import { useId, useState } from 'react'

import { Button } from '../../../components/button'
import type { SpecGroup } from '../../../lib/shop'
import { firstSpecs, specText } from '../../../lib/specs'
import { useShop } from '../../../lib/use-shop'
import { m } from '../../../paraglide/messages'

/** What the product is like, in groups. A long table starts with what matters most. */
export function SpecTable({ groups }: { groups: ReadonlyArray<SpecGroup> }) {
  const { locale } = useShop().shop
  const [open, setOpen] = useState(false)
  const id = useId()
  const first = firstSpecs(groups)
  const total = groups.reduce((sum, { specs }) => sum + specs.length, 0)
  // The rest is in the page too, for search engines.
  const shows = (spec: SpecGroup['specs'][number]) => open || !first || first.has(spec)

  return (
    <>
      <div id={id} className="flex flex-col gap-4">
        {groups.map(({ name, specs }) => (
          <section key={name} hidden={!specs.some(shows)}>
            {(name || groups.length > 1) && (
              <h3 className="mb-1 text-sm font-semibold">{name || m.other_specs()}</h3>
            )}
            <dl>
              {specs.map((spec, index) => (
                <div
                  key={`${index}-${spec.name}`}
                  hidden={!shows(spec)}
                  className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 border-b border-dashed border-border py-2.5 text-sm [&[hidden]]:hidden"
                >
                  <dt className="break-words text-muted-foreground">{spec.name}</dt>
                  <dd className="break-words whitespace-pre-line text-foreground">
                    {specText(spec, locale)}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      {first && (
        <Button
          look="outline"
          aria-expanded={open}
          aria-controls={id}
          className="mt-4 w-full"
          onClick={() => setOpen(!open)}
        >
          {open ? m.product_fewer_specs() : m.product_all_specs({ count: total })}
        </Button>
      )}
    </>
  )
}
