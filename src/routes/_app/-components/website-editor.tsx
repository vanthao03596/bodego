import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { Tabs, TabsList, TabsTab } from '@ui-sdk/react/tabs'
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'

import { Button } from '../../../components/button'
import { ConfirmDialog } from '../../../components/confirm-dialog'
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ExternalIcon,
  MoreIcon,
  RedoIcon,
  UndoIcon,
} from '../../../components/icons'
import { ButtonAnchor } from '../../../components/links'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../../components/menu'
import { toast } from '../../../components/toaster'
import { BusyLabel } from '../../../components/ui'
import { UnsavedChangesGuard } from '../../../components/unsaved-changes-guard'
import type { EditorApi } from '../../../features/website/api'
import { changesOf, looksSame, seenOf, useWebsiteEditor } from '../../../features/website/editor'
import {
  MAX_BLOCKS,
  blockTypeLabels,
  copyBlock,
  hasItems,
  newBlock,
  toForm,
  toPreviewBlock,
  turnsAt,
} from '../../../features/website/model'
import type {
  Blank,
  BlockForm,
  ContentForm,
  Edited,
  Problem,
  Schedule,
} from '../../../features/website/model'
import { shortcutOf } from '../../../features/website/preview'
import type { FromPreview, ShortcutKey, ToPreview } from '../../../features/website/preview'
import type { Plan } from '../../../features/website/times'
import { useCan } from '../../../lib/auth/auth'
import { ApiError } from '../../../lib/api/errors'
import { isOutdated, withSeen } from '../../../lib/crud/seen'
import { counted, formatDateTime } from '../../../lib/format'
import { m } from '../../../lib/text'
import { useIsPhone } from '../../../lib/use-is-phone'
import { cn, errorMessage } from '../../../lib/utils'
import { AddBlockDialog } from './website-add-block'
import { WebsiteBar } from './website-bar'
import { BlanksLeft, selectBlank } from './website-blanks'
import { BlockSettings } from './website-block-settings'
import { BlockList, BlockMenu, VisibleButton, blockButtonId } from './website-blocks'
import type { BlockActions } from './website-blocks'
import { PageSwitcher } from './website-page-switcher'
import { WebsitePreview } from './website-preview'
import type { Device } from './website-preview'
import { ScheduleStrip, TimesDialog } from './website-schedule'
import { ExitButton, WebsiteSkeleton, side, sideWidth } from './website-skeleton'
import { VersionList, versionName } from './website-versions'

const settingsId = 'website-settings'
const menuId = 'website-menu'
/** The last message about the page takes the place of the ones before. */
const ABOUT = 'website'
const WRONG = 'website-wrong'

/** Room for the list and the settings beside each other. */
const wideQuery = () => window.matchMedia?.('(width >= 90rem)')
const useIsWide = () =>
  useSyncExternalStore(
    (onChange) => {
      const media = wideQuery()
      media?.addEventListener('change', onChange)
      return () => media?.removeEventListener('change', onChange)
    },
    () => wideQuery()?.matches ?? false,
  )

/** Not at once: what was just opened takes a moment to be there. */
const goTo = (find: () => HTMLElement | null | undefined) => setTimeout(() => find()?.focus())
const inSettings = (selector: string) =>
  document.querySelector<HTMLElement>(`#${settingsId} ${selector}`)

/** The first field that is wrong, or the button of an image that is missing. */
function wrongField() {
  const wrong = inSettings(':is([aria-invalid="true"], [role="alert"])')
  return wrong?.closest('[role="group"]')?.querySelector('button') ?? wrong
}

export interface PageStatus {
  /** What people read when nothing waits to be saved or published. */
  long: string
  /** On a phone. */
  short: string
}

/** What can be changed besides the blocks, in a tab of its own. */
export interface DetailsProps<T> {
  page: ContentForm<T>
  onChange: (changes: Partial<T>, field?: string) => void
  problems: ReadonlyArray<Problem>
  onUploading: (uploading: boolean) => void
  readOnly: boolean
}

export interface EditorProps<T extends object, TRecord extends Edited<T>> {
  record: TRecord
  api: EditorApi<T, TRecord>
  /** What the page is called. */
  titleOf: (record: TRecord) => string
  /** None: the home page. */
  pageId?: number
  /** Where customers see it, if they do. */
  url?: string
  /** Customers can't open it until it's published. */
  hidden?: PageStatus
  /** Whether customers have ever seen it. */
  seen?: boolean
  /** Everything that has to be mended before customers can see it. */
  check: (page: ContentForm<T>) => Array<Problem>
  /** What a template has left to fill in. Asked for until customers have seen the page. */
  blanksOf?: (page: ContentForm<T>) => Array<Blank>
  detailsLabel: string
  /** What the list of blocks says about them, at its top. */
  detailsHint: string
  details: (props: DetailsProps<T>) => ReactNode
  /** Said when something in them is wrong. */
  wrongDetails: string
  lookOf: (page: ContentForm<T>) => ToPreview['look']
  /** The title above the blocks, if there is one. */
  headingOf?: (page: ContentForm<T>) => string | null
  /** More that can be done with the page. */
  menu?: ReactNode
}

interface ScheduledProps<T, TRecord> {
  /** Set while the version that waits is open: the page as it is. */
  now?: TRecord
  /** The version doesn't wait anymore: when it did. */
  gone?: Schedule | null
  /** What wasn't saved when the version that was open stopped waiting. */
  carried?: ContentForm<T>
  /** Opens the version that waits. */
  onScheduled: (sure?: boolean) => void
  /**
   * Goes back to the page as it is. `sure` doesn't ask about what isn't saved: it's gone, or it's
   * what the page starts with then, because the time came too soon.
   */
  onNow: (sure?: { unsaved?: ContentForm<T> }) => void
}

/**
 * Puts a page together from blocks: the home page with the look of the website, or one of the
 * shop's own. `record` is the page, or the version of it that waits for its time.
 */
export function WebsiteEditor<T extends object, TRecord extends Edited<T>>({
  record,
  api,
  titleOf,
  pageId,
  url,
  hidden,
  seen = true,
  check,
  blanksOf,
  detailsLabel,
  detailsHint,
  details,
  wrongDetails,
  lookOf,
  headingOf,
  menu,
  now,
  gone,
  carried,
  onScheduled,
  onNow,
}: EditorProps<T, TRecord> & ScheduledProps<T, TRecord>) {
  const canEdit = useCan('settings.edit')
  const publish = useMutation(api.publish)
  const saveDraft = useMutation(api.saveDraft)
  const discard = useMutation(api.discardDraft)
  const plan = useMutation(api.schedule.plan)
  const saveSchedule = useMutation(api.schedule.save)
  const callOff = useMutation(api.schedule.callOff)
  const busy = [publish, saveDraft, discard, plan, saveSchedule, callOff].some(
    ({ isPending }) => isPending,
  )
  const editor = useWebsiteEditor<T>(record, api.fields, busy, carried)
  const { page, dirty, setBlocks } = editor
  const { draft } = editor.history.record
  const waiting = now !== undefined
  const { schedule } = now ?? record
  const phone = useIsPhone()
  const wide = useIsWide()
  const [uploads, setUploads] = useState(0)
  const [tab, setTab] = useState<'blocks' | 'details'>('blocks')
  const [chosen, setChosen] = useState<number | null>(null)
  /** The banner, question or review of the block that is open. */
  const [part, setPart] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const [scrolls, setScrolls] = useState(0)
  const [device, setDevice] = useState<Device>('computer')
  /** On a phone there's only room for one of the two. */
  const [looking, setLooking] = useState(false)
  /** The place of the block that is being added. */
  const [adding, setAdding] = useState<number | null>(null)
  const [conflict, setConflict] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  /** Asks whether to publish it with something in brackets. */
  const [unfilled, setUnfilled] = useState<'publish' | 'schedule' | null>(null)
  /** What customers saw before, while someone looks at that instead of editing. */
  const [version, setVersion] = useState<number | null>(null)
  /** Asks when to show it. */
  const [timing, setTiming] = useState(false)
  /** Asks whether to publish the version that waits. */
  const [hurrying, setHurrying] = useState(false)
  /** On the way out, so that nobody is told why twice. */
  const left = useRef(false)
  /** Someone tried to publish: what is wrong shows from then on, until all of it is right. */
  const [checked, setChecked] = useState(false)
  /** What only the API can tell, such as an address that another page has. */
  const [refused, setRefused] = useState<{ field: keyof T; value: unknown; message: string }>()

  const index = page.blocks.findIndex(({ id }) => id === chosen)
  const block = index < 0 ? undefined : page.blocks[index]
  const problems = checked ? check(page) : []
  if (checked && problems.length === 0) setChecked(false)
  if (refused && page[refused.field] === refused.value) {
    problems.push({ field: String(refused.field), message: refused.message, always: false })
  }
  const blanks = useMemo(
    () => (canEdit && !seen ? (blanksOf?.(page) ?? []) : []),
    [canEdit, seen, blanksOf, page],
  )
  useEffect(() => (checked ? () => toast.dismiss(WRONG) : undefined), [checked])
  /** Whether its settings are where the list was. An article needs more room than there is beside it. */
  const takesOver = ({ type }: BlockForm) => !wide || type === 'article'
  const full = page.blocks.length >= MAX_BLOCKS
  const onUploading = (uploading: boolean) => setUploads((count) => count + (uploading ? 1 : -1))

  /** Opens the settings of a block, at one of its banners, questions or reviews. */
  const open = (id: number, blocks = page.blocks, at?: number) => {
    setTab('blocks')
    setChosen(id)
    if (at !== undefined || id !== chosen) {
      const found = blocks.find((one) => one.id === id)
      setPart(at ?? found?.banners.at(0)?.id ?? found?.items.at(0)?.id ?? null)
    }
  }
  const openAndScroll = (id: number, blocks = page.blocks, at?: number) => {
    open(id, blocks, at)
    setScrolls(scrolls + 1)
  }
  const insert = (place: number, added: (typeof page.blocks)[number]) => {
    setBlocks((all) => all.toSpliced(place, 0, added))
    setLooking(false)
    openAndScroll(added.id, [added])
    goTo(() => inSettings('h2'))
  }
  const actions: BlockActions = {
    onToggle: (id) =>
      setBlocks((all) =>
        all.map((one) => (one.id === id ? { ...one, visible: !one.visible } : one)),
      ),
    onCopy: (id) => {
      const place = page.blocks.findIndex((one) => one.id === id)
      insert(place + 1, copyBlock(page.blocks[place]))
    },
    onRemove: (id) => {
      const place = page.blocks.findIndex((one) => one.id === id)
      const next = page.blocks.at(place + 1) ?? page.blocks.at(place - 1)
      if (id === chosen) setChosen(null)
      setBlocks((all) => all.filter((one) => one.id !== id))
      toast.success(m.website_block_deleted(), ABOUT)
      goTo(() => (next ? document.getElementById(blockButtonId(next.id)) : null))
    },
    onAdd: setAdding,
  }

  const showProblem = ({ block: id, part: at }: Problem) => {
    setLooking(false)
    const wrong = page.blocks.find((one) => one.id === id)
    if (wrong) {
      openAndScroll(wrong.id, page.blocks, at)
      toast.error(m.website_name_incomplete({ name: blockTypeLabels[wrong.type] }), WRONG)
      goTo(wrongField)
    } else {
      setTab('details')
      toast.error(wrongDetails, WRONG)
      goTo(wrongField)
    }
  }
  /** Goes to the first place in brackets, to type over it. */
  const fillIn = () => {
    const [first] = blanks
    setLooking(false)
    if (first.block === undefined) setTab('details')
    else openAndScroll(first.block, page.blocks, first.part)
    setTimeout(() => selectBlank(() => document.getElementById(settingsId)))
  }
  const ready = canEdit && uploads === 0 && !busy
  const canSaveDraft = ready && dirty && !waiting
  const canPublish = ready && (dirty || (!waiting && (draft !== null || hidden !== undefined)))
  const canPlan = ready && !waiting && !schedule?.running
  const onSaved = (message: string) => (saved: TRecord) => {
    editor.onSaved(saved, page)
    toast.success(message, ABOUT)
  }
  const onError = (error: Error) => {
    if (isOutdated(error)) {
      setConflict(true)
      return
    }
    const wrong = error instanceof ApiError ? error.fieldErrors : {}
    const field = api.fields.find((one) => typeof one === 'string' && one in wrong)
    if (field) {
      setRefused({ field, value: page[field], message: wrong[String(field)] })
      setLooking(false)
      setTab('details')
      goTo(wrongField)
    }
    toast.error(
      m.couldnt_save({ error: field ? wrong[String(field)] : errorMessage(error) }),
      field ? WRONG : ABOUT,
    )
  }
  /** Shows what is in the way, if anything is. */
  const passes = (wrong: Array<Problem>) => {
    setChecked(wrong.length > 0)
    if (wrong.length > 0) showProblem(wrong[0])
    return wrong.length === 0
  }
  const submitDraft = () => {
    if (!canSaveDraft || !passes(check(page).filter(({ always }) => always))) return
    saveDraft.mutate(withSeen(changesOf<T>(editor.history), editor.history.record), {
      onSuccess: onSaved(m.website_draft_saved()),
      onError,
    })
  }
  /** Nobody publishes what someone else has put into the draft without seeing it. */
  const all = () => ({ ...changesOf<T>(editor.history), seen: seenOf<T>(editor.history) })
  const publishedText = () =>
    !schedule
      ? m.website_published()
      : schedule.running && schedule.endsAt
        ? m.website_published_until({ end: formatDateTime(schedule.endsAt) })
        : m.website_published_beside()
  const submit = (anyway = false) => {
    if (!canPublish || !passes(check(page))) return
    if (waiting) {
      const running = schedule?.running === true
      const changes = withSeen(changesOf<T>(editor.history), editor.history.record)
      saveSchedule.mutate(
        { changes, running },
        {
          onSuccess: ({ next }) =>
            next &&
            onSaved(
              running ? m.website_schedule_returning_saved() : m.website_schedule_version_saved(),
            )(next),
          onError,
        },
      )
      return
    }
    if (blanks.length > 0 && !anyway) {
      setUnfilled('publish')
      return
    }
    publish.mutate(all(), { onSuccess: onSaved(publishedText()), onError })
  }
  const askTimes = (anyway = false) => {
    if (!canPlan || !passes(check(page))) return
    if (blanks.length > 0 && !anyway) setUnfilled('schedule')
    else setTiming(true)
  }
  const leave = (unsaved?: ContentForm<T>) => {
    left.current = true
    onNow({ unsaved })
  }
  /** What was open here is gone. */
  const startAgain = (next: TRecord) => {
    if (waiting) leave()
    else {
      editor.open(next)
      setChosen(null)
      setChecked(false)
    }
  }
  const submitPlan = (times: Plan) =>
    plan.mutate(
      { ...all(), ...times },
      {
        onSuccess: (saved) => {
          const { startsAt, endsAt } = times
          setTiming(false)
          startAgain(saved)
          toast.success(
            startsAt
              ? m.website_schedule_saved({ time: formatDateTime(startsAt) })
              : m.website_published_until({ end: formatDateTime(endsAt ?? '') }),
            ABOUT,
          )
          // There is nothing else of a page that customers have never seen.
          if (startsAt && !seen) onScheduled(true)
        },
        onError: (error) => {
          const wrong = error instanceof ApiError ? Object.keys(error.fieldErrors) : []
          if (wrong.some((field) => field === 'startsAt' || field === 'endsAt')) return
          setTiming(false)
          onError(error)
        },
      },
    )
  /** Publishes the version that waits, with what isn't saved yet. */
  const hurry = () =>
    saveSchedule.mutate(
      { changes: all(), running: false, startsAt: null },
      {
        onSuccess: () => {
          toast.success(m.website_published(), ABOUT)
          leave()
        },
        onError,
      },
    )
  const onGone = useEffectEvent(() => {
    const why =
      !gone || Date.parse(turnsAt(gone)) > Date.now()
        ? m.website_schedule_gone()
        : gone.running
          ? m.website_schedule_over()
          : m.website_schedule_started()
    toast.success(dirty ? `${why} ${m.website_schedule_carried()}` : why, ABOUT)
    leave(dirty ? page : undefined)
  })
  useEffect(() => {
    if (gone !== undefined && !busy && !left.current) onGone()
  }, [gone, busy])

  const looksBack = version !== null
  const { data: versions } = useQuery({ ...api.versions, enabled: looksBack })
  const { data: older, isPlaceholderData: loadsOlder } = useQuery({
    ...api.version(version ?? 0),
    enabled: looksBack,
    placeholderData: keepPreviousData,
  })
  const olderPage = useMemo(() => older && toForm<T>(older, api.fields), [older, api])
  const shownPage = looksBack && olderPage ? olderPage : page
  const nameOfVersion = versions
    ?.filter(({ id }) => id === version)
    .map(versionName)
    .join('')
  const closeVersions = () => {
    setVersion(null)
    setLooking(false)
    goTo(() => document.getElementById(menuId))
  }
  const restore = (restored: ContentForm<T>) => {
    const incomplete = check(restored).length > 0
    editor.restore(restored)
    closeVersions()
    setChosen(null)
    setTab('blocks')
    setChecked(incomplete)
    if (incomplete) toast.error(m.website_restored_incomplete(), WRONG)
    else toast.success(waiting ? m.website_schedule_restored() : m.website_restored(), ABOUT)
  }

  const press = (key: ShortcutKey) => {
    if (version !== null) return
    if (key === 'save') (waiting ? submit : submitDraft)()
    else if (canEdit) editor[key]()
  }
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const key = shortcutOf(event)
    if (!key) return
    // A dialog over the page has its own fields.
    if (event.target instanceof Element && event.target.closest('[role$="dialog"]')) return
    event.preventDefault()
    press(key)
  })
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  const onMessage = (message: FromPreview) => {
    if (version !== null) return
    if (message.type === 'key') press(message.key)
    else if (message.type === 'add') {
      if (!canEdit || full) return
      const { after } = message
      const place = page.blocks.findIndex((one) => one.id === after)
      setAdding(place < 0 ? page.blocks.length : place + 1)
    } else if (message.type === 'choose') {
      setLooking(false)
      if (typeof message.block === 'number') open(message.block)
      // The logo isn't part of a page of the shop's own.
      else if (message.block === (headingOf ? 'title' : 'look')) {
        setChosen(null)
        setTab('details')
      }
    }
  }

  const { blocks } = shownPage
  const look = useMemo(() => lookOf(shownPage), [lookOf, shownPage])
  const shown = useMemo(() => blocks.filter(({ visible }) => visible).map(toPreviewBlock), [blocks])
  const status = !canEdit
    ? draft
      ? m.website_view_only_draft()
      : m.website_view_only()
    : uploads > 0
      ? m.website_uploading()
      : dirty
        ? phone
          ? m.website_unsaved_short()
          : m.website_unsaved()
        : waiting
          ? phone
            ? m.website_schedule_not_seen_short()
            : m.website_schedule_not_seen()
          : draft && !phone
            ? m.website_draft_of({ name: draft.savedBy, time: formatDateTime(draft.savedAt) })
            : draft && !hidden
              ? m.website_draft()
              : phone
                ? (hidden?.short ?? m.website_live_short())
                : (hidden?.long ?? m.website_no_changes())
  /** Whether there is another way to publish beside the button. On a phone it's in the menu. */
  const splits = !phone && !waiting && !schedule?.running
  const slides = block?.banners.filter(({ visible }) => visible) ?? []
  // Without one of them, there is a first banner anyway, and all questions are closed.
  const slide =
    block && hasItems(block.type)
      ? block.items.findIndex(({ id }) => id === part)
      : Math.max(
          0,
          slides.findIndex(({ id }) => id === part),
        )

  const replaces = tab === 'blocks' && block !== undefined && takesOver(block)
  const blockSettings = block && (
    <section id={settingsId} aria-label={m.website_block_settings()}>
      <div className="sticky top-0 z-10 flex min-h-12 items-center gap-1 border-b border-border bg-surface px-2">
        {replaces && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={m.website_back_to_blocks()}
            onClick={() => {
              setChosen(null)
              goTo(() => document.getElementById(blockButtonId(block.id)))
            }}
          >
            <ChevronLeftIcon />
          </Button>
        )}
        <h2
          tabIndex={-1}
          className={cn(
            'min-w-0 flex-1 truncate text-sm font-semibold outline-none',
            !replaces && 'pl-2',
          )}
        >
          {blockTypeLabels[block.type]}
        </h2>
        {canEdit && (
          <>
            <VisibleButton block={block} onToggle={actions.onToggle} />
            <BlockMenu block={block} index={index} full={full} {...actions} />
          </>
        )}
      </div>
      {!block.visible && (
        <p className="border-b border-border bg-muted px-4 py-2.5 text-sm">
          {m.website_hidden_block()}
        </p>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 p-4">
        <BlockSettings
          key={block.id}
          block={block}
          editor={editor}
          problems={problems.filter((one) => one.block === block.id)}
          onUploading={onUploading}
          readOnly={!canEdit}
          part={part}
          onPart={setPart}
        />
      </div>
    </section>
  )

  return (
    <div data-whole-screen className="flex h-dvh flex-col">
      {looksBack ? (
        <WebsiteBar
          back={
            <Button
              variant="ghost"
              aria-label={m.website_back_to_editing()}
              title={m.website_back_to_editing()}
              onClick={closeVersions}
            >
              <ArrowLeftIcon />
            </Button>
          }
          title={<span className="truncate">{m.website_versions()}</span>}
          status={nameOfVersion ? m.website_looking_at({ version: nameOfVersion }) : m.loading()}
          device={phone ? undefined : device}
          onDevice={setDevice}
        >
          {canEdit && (
            <Button
              variant="primary"
              disabled={!olderPage || loadsOlder || looksSame(olderPage, page)}
              onClick={() => olderPage && restore(olderPage)}
            >
              {m.website_restore()}
            </Button>
          )}
        </WebsiteBar>
      ) : (
        <WebsiteBar
          back={
            waiting && seen ? (
              <Button
                variant="ghost"
                aria-label={m.website_schedule_back()}
                title={m.website_schedule_back()}
                onClick={() => onNow()}
              >
                <ArrowLeftIcon />
              </Button>
            ) : (
              <ExitButton />
            )
          }
          title={
            waiting && seen ? (
              <span className="truncate">
                {schedule?.running ? m.website_schedule_returning() : m.website_schedule_version()}
              </span>
            ) : (
              <PageSwitcher title={titleOf(record)} pageId={pageId} />
            )
          }
          status={status}
          device={phone ? undefined : device}
          onDevice={setDevice}
        >
          {url && !phone && !waiting && (
            <ButtonAnchor
              variant="ghost"
              href={url}
              target="_blank"
              rel="noreferrer"
              aria-label={m.website_open()}
              title={m.website_open()}
            >
              <ExternalIcon />
            </ButtonAnchor>
          )}
          {canEdit && (
            <>
              <Button
                variant="ghost"
                aria-label={m.undo()}
                title={`${m.undo()} (Ctrl+Z)`}
                disabled={!editor.canUndo}
                onClick={editor.undo}
              >
                <UndoIcon />
              </Button>
              <Button
                variant="ghost"
                aria-label={m.website_redo()}
                title={`${m.website_redo()} (Ctrl+Shift+Z)`}
                disabled={!editor.canRedo}
                onClick={editor.redo}
              >
                <RedoIcon />
              </Button>
            </>
          )}
          <Menu>
            <MenuTrigger id={menuId} variant="ghost" aria-label={m.website_more()}>
              <MoreIcon />
            </MenuTrigger>
            <MenuContent align="end">
              {phone && canEdit && !waiting && (
                <>
                  <MenuItem disabled={!canSaveDraft} onSelect={submitDraft}>
                    {m.save_draft()}
                  </MenuItem>
                  {!schedule?.running && (
                    <MenuItem disabled={!canPlan} onSelect={() => askTimes()}>
                      {m.website_schedule()}
                    </MenuItem>
                  )}
                  <MenuSeparator />
                </>
              )}
              <MenuItem
                disabled={!seen}
                onSelect={() => {
                  setVersion(0)
                  setLooking(false)
                }}
              >
                {m.website_versions()}
              </MenuItem>
              {(!waiting || !seen) && menu}
              {canEdit && draft && seen && (
                <>
                  <MenuSeparator />
                  <MenuItem
                    disabled={!ready}
                    onSelect={() => setDiscarding(true)}
                    className="text-danger"
                  >
                    {m.website_discard_draft()}
                  </MenuItem>
                </>
              )}
            </MenuContent>
          </Menu>
          {canEdit && (
            <>
              {!phone && !waiting && (
                <Button
                  disabled={!canSaveDraft}
                  title={`${m.save_draft()} (Ctrl+S)`}
                  onClick={submitDraft}
                  className="ml-1"
                >
                  <BusyLabel busy={saveDraft.isPending}>{m.save_draft()}</BusyLabel>
                </Button>
              )}
              <div className="ml-1 flex gap-px">
                <Button
                  variant="primary"
                  disabled={!canPublish}
                  onClick={() => submit()}
                  className={splits ? 'rounded-r-none' : undefined}
                >
                  <BusyLabel busy={publish.isPending || (waiting && saveSchedule.isPending)}>
                    {waiting ? m.save() : m.website_publish()}
                  </BusyLabel>
                </Button>
                {splits && (
                  <Menu>
                    <MenuTrigger
                      variant="primary"
                      aria-label={m.website_publish_options()}
                      title={m.website_publish_options()}
                      disabled={!canPlan}
                      className="rounded-l-none px-1.5"
                    >
                      <ChevronDownIcon />
                    </MenuTrigger>
                    <MenuContent align="end">
                      <MenuItem onSelect={() => askTimes()}>{m.website_schedule()}</MenuItem>
                    </MenuContent>
                  </Menu>
                )}
              </div>
            </>
          )}
        </WebsiteBar>
      )}
      {schedule && !looksBack && (
        <ScheduleStrip
          schedule={schedule}
          saving={saveSchedule}
          onTimes={(times, onSuccess) =>
            saveSchedule.mutate({ ...times, running: schedule.running }, { onSuccess })
          }
          callOff={callOff}
          waiting={waiting}
          hidden={hidden !== undefined}
          drafted={(now ?? record).draft !== null}
          dirty={dirty}
          onOpen={() => onScheduled()}
          onNow={() => ready && passes(check(page)) && setHurrying(true)}
          onLeave={startAgain}
        />
      )}
      <div className="flex min-h-0 flex-1">
        <aside
          aria-label={m.website_what_to_edit()}
          className={cn(
            side,
            replaces && !looksBack && block.type === 'article'
              ? 'md:w-[min(32.5rem,50vw)]'
              : sideWidth,
            'flex flex-col md:border-r',
            phone && looking && 'hidden',
          )}
        >
          {looksBack && (
            <VersionList
              query={api.versions}
              live={!hidden}
              chosen={version}
              onChoose={(next) => {
                setVersion(next)
                setLooking(true)
              }}
            />
          )}
          <div className={cn((replaces || looksBack) && 'hidden')}>
            <Tabs
              value={tab}
              onValueChange={(next) => setTab(next === 'details' ? 'details' : 'blocks')}
              className="sticky top-0 z-10 border-b border-border bg-surface px-3 pt-1"
            >
              <TabsList aria-label={m.website_what_to_edit()} className="border-0">
                <TabsTab value="blocks">{m.website_blocks()}</TabsTab>
                <TabsTab value="details">{detailsLabel}</TabsTab>
              </TabsList>
            </Tabs>
            {tab === 'blocks' ? (
              <BlockList
                blocks={page.blocks}
                chosen={chosen}
                incomplete={new Set(problems.flatMap((one) => one.block ?? []))}
                onChoose={(id) => {
                  openAndScroll(id)
                  if (takesOver(page.blocks.find((one) => one.id === id)!)) {
                    goTo(() => inSettings('h2'))
                  }
                }}
                onOver={setOver}
                onReorder={(next) => setBlocks(() => next)}
                top={detailsHint}
                onTop={() => setTab('details')}
                actions={canEdit ? actions : undefined}
              />
            ) : (
              <div id={settingsId}>
                {details({
                  page,
                  onChange: editor.set,
                  problems: problems.filter((one) => one.block === undefined),
                  onUploading,
                  readOnly: !canEdit,
                })}
              </div>
            )}
          </div>
          {replaces && !looksBack && blockSettings}
          {blanks.length > 0 && !looksBack && (
            <BlanksLeft count={blanks.length} onFill={() => fillIn()} />
          )}
        </aside>
        <main
          className={cn('min-w-0 flex-1 bg-canvas *:max-w-none', phone && !looking && 'hidden')}
        >
          <WebsitePreview
            webUrl={record.webUrl}
            device={phone ? 'phone' : device}
            look={look}
            title={headingOf?.(shownPage) ?? null}
            blocks={shown}
            chosen={tab === 'blocks' && !looksBack ? chosen : null}
            over={looksBack ? null : over}
            slide={slide}
            scrolls={scrolls}
            canAdd={canEdit && !full && !looksBack}
            still={looksBack}
            onMessage={onMessage}
          />
        </main>
        {wide && tab === 'blocks' && !looksBack && !replaces && (
          <aside
            aria-label={m.website_block_settings()}
            className={cn(side, sideWidth, 'border-l')}
          >
            {blockSettings ?? (
              <p className="p-6 text-sm text-muted-foreground">{m.website_choose_block()}</p>
            )}
          </aside>
        )}
      </div>
      {phone && (
        <nav
          aria-label={m.website_edit_or_preview()}
          className="grid grid-cols-2 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]"
        >
          {[
            { label: looksBack ? m.website_versions() : m.edit(), preview: false },
            { label: m.website_preview(), preview: true },
          ].map(({ label, preview }) => (
            <button
              key={label}
              type="button"
              aria-pressed={looking === preview}
              onClick={() => {
                setLooking(preview)
                if (preview) setScrolls(scrolls + 1)
              }}
              className={cn(
                'min-h-12 border-t-2 text-sm font-medium',
                looking === preview
                  ? 'border-primary text-link'
                  : 'border-transparent text-muted-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      {adding !== null && (
        <AddBlockDialog
          onPick={(type) => {
            setAdding(null)
            insert(adding, newBlock(type))
          }}
          onClose={() => setAdding(null)}
        />
      )}
      {discarding && draft && (
        <ConfirmDialog
          title={m.website_discard_draft_question()}
          description={m.website_discard_draft_hint()}
          confirmLabel={m.website_discard_draft()}
          cancelLabel={m.keep_editing()}
          onConfirm={() => {
            setDiscarding(false)
            discard.mutate(draft.savedAt, {
              onSuccess: (live) => {
                editor.onDiscarded(live)
                setChecked(false)
                toast.success(m.website_draft_discarded(), ABOUT)
              },
              onError,
            })
          }}
          onCancel={() => setDiscarding(false)}
        />
      )}
      {unfilled && blanks.length > 0 && (
        <ConfirmDialog
          title={m.website_blanks_question({ count: counted(blanks.length) })}
          description={m.website_blanks_hint({ example: blanks[0].text })}
          confirmLabel={m.website_publish_anyway()}
          cancelLabel={m.website_fill_in()}
          tone="primary"
          onConfirm={() => {
            setUnfilled(null)
            if (unfilled === 'schedule') askTimes(true)
            else submit(true)
          }}
          onCancel={() => {
            setUnfilled(null)
            fillIn()
          }}
        />
      )}
      {timing && (
        <TimesDialog
          schedule={schedule}
          hidden={hidden !== undefined}
          about="new"
          saving={plan}
          onSubmit={submitPlan}
          onClose={() => {
            plan.reset()
            setTiming(false)
          }}
        />
      )}
      {hurrying && (
        <ConfirmDialog
          title={m.website_schedule_now_question()}
          description={
            schedule?.endsAt
              ? m.website_schedule_now_until({ end: formatDateTime(schedule.endsAt) })
              : m.website_schedule_now_hint()
          }
          confirmLabel={m.website_schedule_publish_now()}
          tone="primary"
          onConfirm={() => {
            setHurrying(false)
            hurry()
          }}
          onCancel={() => setHurrying(false)}
        />
      )}
      {conflict && (
        <ConfirmDialog
          title={m.website_conflict()}
          description={m.website_conflict_hint()}
          confirmLabel={m.discard_my_changes_and_show()}
          cancelLabel={m.keep_editing()}
          onConfirm={() => {
            setConflict(false)
            setChosen(null)
            setChecked(false)
            editor.open(record)
          }}
          onCancel={() => setConflict(false)}
        />
      )}
      <UnsavedChangesGuard dirty={dirty || uploads > 0} saving={busy} />
    </div>
  )
}

/** The page, or with `scheduled` the version of it that waits for its time. */
export function PageOrScheduled<T extends object, TRecord extends Edited<T>>({
  scheduled,
  onScheduled,
  ...props
}: EditorProps<T, TRecord> & {
  scheduled: boolean
  onScheduled: (scheduled: boolean, sure: boolean) => void
}) {
  const [carried, setCarried] = useState<ContentForm<T>>()
  const modes = {
    onScheduled: (sure = false) => {
      setCarried(undefined)
      onScheduled(true, sure)
    },
    onNow: (sure?: { unsaved?: ContentForm<T> }) => {
      setCarried(sure?.unsaved)
      onScheduled(false, sure !== undefined)
    },
  }
  return scheduled ? (
    <Scheduled {...props} {...modes} />
  ) : (
    <WebsiteEditor key="now" {...props} {...modes} carried={carried} />
  )
}

function Scheduled<T extends object, TRecord extends Edited<T>>({
  record: now,
  ...props
}: EditorProps<T, TRecord> & Pick<ScheduledProps<T, TRecord>, 'onScheduled' | 'onNow'>) {
  const { schedule } = now
  /** What was open first. After the start another version waits: the one that customers saw before. */
  const [opened, setOpened] = useState(schedule)
  const gone = !schedule || schedule.hides || schedule.running !== opened?.running
  if (!gone && schedule !== opened) setOpened(schedule)
  const { data, error } = useQuery({
    ...props.api.schedule.query(schedule?.savedAt),
    placeholderData: keepPreviousData,
  })
  if (error && !data) throw error
  return data ? (
    <WebsiteEditor
      key="scheduled"
      {...props}
      record={data}
      now={now}
      gone={gone ? opened : undefined}
    />
  ) : (
    <WebsiteSkeleton title={props.titleOf(now)} />
  )
}
