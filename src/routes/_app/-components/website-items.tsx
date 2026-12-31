import { Button } from '../../../components/button'
import { ChoiceField, TextField, TextareaField } from '../../../components/form-fields'
import { imageUrl } from '../../../features/products/model'
import { MAX_QUESTIONS, MAX_REVIEWS, newItem } from '../../../features/website/model'
import type { BlockForm, ItemForm } from '../../../features/website/model'
import { counted } from '../../../lib/format'
import { m } from '../../../lib/text'
import { WebsiteImageField } from './website-image'
import { PartList } from './website-parts'
import type { OpenPart, SettingsProps } from './website-parts'

/** The questions of a block with their answers, in order. The preview opens the one that is open here. */
export function QuestionSettings({ open, onOpen, ...props }: SettingsProps & OpenPart) {
  const { block, editor, problems, readOnly } = props
  return (
    <>
      <ItemsTitle {...props} />
      <p className="text-sm text-muted-foreground">
        {m.website_questions_hint({ max: counted(MAX_QUESTIONS) })}
      </p>
      <PartList
        parts={block.items}
        onPartsChange={(items) => editor.setBlock(block.id, { items })}
        look={({ title, body }) => ({
          title: title || m.website_no_question(),
          note: body || m.website_no_answer_yet(),
        })}
        label={m.website_order_of_questions()}
        most={MAX_QUESTIONS}
        addLabel={m.website_add_question()}
        onNew={newItem}
        error={problems.find(({ field }) => field === 'items')?.message}
        {...{ open, onOpen, problems, readOnly }}
      >
        {(item, onRemove) => {
          const { set, wrong } = fieldsOf(props, item)
          return (
            <>
              <TextareaField
                label={m.website_question()}
                error={wrong('title')}
                rows={2}
                value={item.title}
                maxLength={200}
                disabled={readOnly}
                // It's one line on the website.
                onChange={({ target }) =>
                  set({ title: target.value.replaceAll(/\s*\n\s*/g, ' ') }, 'title')
                }
              />
              <TextareaField
                label={m.website_answer()}
                error={wrong('body')}
                rows={6}
                value={item.body}
                disabled={readOnly}
                onChange={({ target }) => set({ body: target.value }, 'body')}
              />
              {!readOnly && (
                <Button variant="danger" className="justify-self-start" onClick={onRemove}>
                  {m.website_delete_question()}
                </Button>
              )}
            </>
          )
        }}
      </PartList>
    </>
  )
}

const ratings = ['0', '5', '4', '3', '2', '1'] as const
const stars = (count: number) => m.website_stars({ count: counted(count) })
const ratingLabels = {
  '0': m.website_no_stars(),
  '1': stars(1),
  '2': stars(2),
  '3': stars(3),
  '4': stars(4),
  '5': stars(5),
}

/** What customers say, as staff type it in. */
export function ReviewSettings({ open, onOpen, ...props }: SettingsProps & OpenPart) {
  const { block, editor, problems, onUploading, readOnly } = props
  return (
    <>
      <ItemsTitle {...props} />
      <p className="text-sm text-muted-foreground">
        {m.website_reviews_hint({ max: counted(MAX_REVIEWS) })}
      </p>
      <PartList
        parts={block.items}
        onPartsChange={(items) => editor.setBlock(block.id, { items })}
        look={({ title, body, imageId }) => ({
          title: title || m.website_no_customer(),
          note: body || m.website_no_review_yet(),
          image: imageId && (
            <img
              src={imageUrl(imageId)}
              alt=""
              className="size-9 shrink-0 rounded-xs bg-muted object-cover"
            />
          ),
        })}
        label={m.website_order_of_reviews()}
        most={MAX_REVIEWS}
        addLabel={m.website_add_review()}
        onNew={newItem}
        error={problems.find(({ field }) => field === 'items')?.message}
        {...{ open, onOpen, problems, readOnly }}
      >
        {(item, onRemove) => {
          const { set, wrong } = fieldsOf(props, item)
          return (
            <>
              <TextareaField
                label={m.website_review_text()}
                error={wrong('body')}
                rows={5}
                value={item.body}
                disabled={readOnly}
                onChange={({ target }) => set({ body: target.value }, 'body')}
              />
              <TextField
                label={m.website_customer_name()}
                error={wrong('title')}
                value={item.title}
                maxLength={60}
                autoComplete="off"
                disabled={readOnly}
                onChange={({ target }) => set({ title: target.value }, 'title')}
              />
              <TextField
                label={m.website_review_detail()}
                hint={m.website_review_detail_hint()}
                value={item.detail}
                maxLength={80}
                autoComplete="off"
                disabled={readOnly}
                onChange={({ target }) => set({ detail: target.value }, 'detail')}
              />
              <ChoiceField
                label={m.website_review_rating()}
                options={ratings}
                labels={ratingLabels}
                value={ratings.find((one) => Number(one) === item.rating) ?? '0'}
                onValueChange={(next) => set({ rating: Number(next) })}
                disabled={readOnly}
              />
              <WebsiteImageField
                label={m.image()}
                hint={m.website_review_image_hint()}
                value={item.imageId}
                onValueChange={(imageId) => set({ imageId })}
                onUploading={onUploading}
                readOnly={readOnly}
                disabled={readOnly}
                className={item.imageId ? 'size-24' : 'w-full py-3'}
              />
              {!readOnly && (
                <Button variant="danger" className="justify-self-start" onClick={onRemove}>
                  {m.website_delete_review()}
                </Button>
              )}
            </>
          )
        }}
      </PartList>
    </>
  )
}

/** How to change one of them, and what is wrong with it. */
const fieldsOf = ({ editor, problems }: SettingsProps, { id }: ItemForm) => ({
  set: (changes: Partial<ItemForm>, field?: string) => editor.setItem(id, changes, field),
  wrong: (field: keyof ItemForm) =>
    problems.find((one) => one.part === id && one.field === field)?.message,
})

/** Above all of them. */
export function ItemsTitle({
  block,
  editor,
  readOnly,
}: Pick<SettingsProps, 'editor' | 'readOnly'> & { block: Pick<BlockForm, 'id' | 'title'> }) {
  return (
    <TextField
      label={m.website_title()}
      hint={m.website_title_optional()}
      value={block.title}
      maxLength={100}
      autoComplete="off"
      disabled={readOnly}
      onChange={({ target }) => editor.setBlock(block.id, { title: target.value }, 'title')}
    />
  )
}
