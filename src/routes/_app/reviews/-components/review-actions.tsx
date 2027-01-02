import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useWatch } from 'react-hook-form'

import { Button } from '../../../../components/button'
import { FormDialog } from '../../../../components/form-dialog'
import { TextareaField } from '../../../../components/form-fields'
import { ChevronDownIcon } from '../../../../components/icons'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '../../../../components/menu'
import { toast } from '../../../../components/toaster'
import { Badge } from '../../../../components/ui'
import type { BadgeTone } from '../../../../components/ui'
import { answerReview } from '../../../../features/reviews/api'
import {
  authorOf,
  declineReasonLabels,
  declineReasons,
  replySchema,
  reviewStatusLabels,
} from '../../../../features/reviews/model'
import type { Review, ReviewStatus } from '../../../../features/reviews/model'
import { useCan } from '../../../../lib/auth/auth'
import { m } from '../../../../lib/text'
import { useZodForm } from '../../../../lib/use-zod-form'
import { errorMessage } from '../../../../lib/utils'
import { ReviewText } from './review-content'

const tones: Record<ReviewStatus, BadgeTone> = {
  waiting: 'amber',
  published: 'green',
  declined: 'gray',
}

/** Whether the website shows it, and what staff can do about that. */
export function ReviewActions({ review }: { review: Review }) {
  const { status, reason, reply } = review
  const hint = useId()
  const canAnswer = useCan('reviews.edit')
  const [replying, setReplying] = useState(false)
  const answer = useMutation(answerReview(review))
  // The row can be gone from the list before this is over.
  const send = (body: Parameters<typeof answer.mutate>[0], message: string) =>
    void answer.mutateAsync(body).then(
      () => toast.success(message),
      (error: unknown) => toast.error(errorMessage(error)),
    )
  const publish = () => send({ status: 'published' }, m.reviews_now_published())

  return (
    <div className="grid justify-items-start gap-2">
      {/* The buttons say it of one that waits. */}
      {(status !== 'waiting' || !canAnswer) && (
        <div>
          <Badge tone={tones[status]}>{reviewStatusLabels[status]}</Badge>
          {reason && <p className="mt-1 text-muted-foreground">{declineReasonLabels[reason]}</p>}
        </div>
      )}
      {canAnswer && (
        <div className="flex flex-wrap gap-2 xl:flex-nowrap">
          {status !== 'published' && (
            <Button
              variant={status === 'waiting' ? 'primary' : 'secondary'}
              disabled={answer.isPending}
              onClick={publish}
            >
              {m.reviews_publish()}
            </Button>
          )}
          {status !== 'declined' && (
            <>
              <Button onClick={() => setReplying(true)}>
                {reply ? m.reviews_edit_reply() : m.reviews_write_reply()}
              </Button>
              <Menu>
                <MenuTrigger disabled={answer.isPending}>
                  {m.reviews_decline()}
                  <ChevronDownIcon />
                </MenuTrigger>
                <MenuContent aria-describedby={hint} className="max-w-72">
                  <MenuGroup>
                    <MenuGroupLabel>{m.reviews_why_decline()}</MenuGroupLabel>
                    {declineReasons.map((why) => (
                      <MenuItem
                        key={why}
                        onSelect={() =>
                          send({ status: 'declined', reason: why }, m.reviews_now_declined())
                        }
                      >
                        {declineReasonLabels[why]}
                      </MenuItem>
                    ))}
                  </MenuGroup>
                  <MenuSeparator />
                  <p id={hint} className="px-2 py-1.5 text-xs text-muted-foreground">
                    {m.reviews_few_stars_is_no_reason()}
                  </p>
                </MenuContent>
              </Menu>
            </>
          )}
        </div>
      )}
      {replying && <ReplyDialog review={review} onClose={() => setReplying(false)} />}
    </div>
  )
}

/** Replying to one that waits publishes it too: until then nobody would see the reply. */
function ReplyDialog({ review, onClose }: { review: Review; onClose: () => void }) {
  const waiting = review.status === 'waiting'
  const answer = useMutation(answerReview(review))
  const {
    register,
    submit,
    control,
    formState: { errors, isDirty },
  } = useZodForm({
    schema: replySchema,
    values: { reply: review.reply },
    onSubmit: ({ reply }) => {
      const saved = reply ? m.reviews_reply_saved() : m.reviews_reply_removed()
      void answer.mutateAsync(waiting ? { status: 'published', reply } : { reply }).then(
        () => {
          onClose()
          toast.success(waiting ? m.reviews_published_with_reply() : saved)
        },
        () => {}, // The dialog says it.
      )
    },
  })
  const reply = useWatch({ control, name: 'reply' })
  return (
    <FormDialog
      title={m.reviews_reply_to({ name: authorOf(review) })}
      submitLabel={waiting ? m.reviews_publish_with_reply() : m.save()}
      needsPerson
      wide
      pending={answer.isPending}
      error={answer.error}
      disabled={!isDirty || (!review.reply && reply.trim() === '')}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="grid max-h-60 gap-2 overflow-y-auto rounded-md bg-muted px-3 py-2 text-sm">
        <ReviewText review={review} whole />
      </div>
      <TextareaField
        label={m.reviews_reply()}
        hint={review.reply ? m.reviews_reply_empty_to_remove() : m.reviews_reply_hint()}
        rows={4}
        error={errors.reply?.message}
        {...register('reply')}
      />
    </FormDialog>
  )
}
