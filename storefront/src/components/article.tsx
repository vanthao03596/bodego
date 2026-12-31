import { articleHtml } from '../lib/article'
import type { Block } from '../lib/shop'
import { useShop } from '../lib/use-shop'
import { Bar } from './bar'

/** Narrower than the rest of the page: long lines are hard to read. */
export const articleColumn = 'shell max-w-3xl'

/** A long text with headings, lists and images. */
export function Article({ block, first }: { block: Block; first: boolean }) {
  const { site } = useShop()
  return (
    <section className={articleColumn}>
      {block.html === null ? (
        <p className="prose-article">
          {['w-1/2', 'w-full', 'w-full', 'w-3/4'].map((width, index) => (
            <Bar key={index} className={width} />
          ))}
        </p>
      ) : (
        <div
          className="prose prose-article"
          dangerouslySetInnerHTML={{ __html: articleHtml(block, { site: site.url, first }) }}
        />
      )}
    </section>
  )
}
