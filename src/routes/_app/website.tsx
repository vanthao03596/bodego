import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/lora/500.css'
import '@fontsource/nunito/700.css'
import '@fontsource/playfair-display/500.css'
import '@fontsource/wix-madefor-display/500.css'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, useCanGoBack, useRouter } from '@tanstack/react-router'
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'
import { Tabs, TabsList, TabsTab } from '@ui-sdk/react/tabs'
import { useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from 'react'

import { Button } from '../../components/button'
import { ConfirmDialog } from '../../components/confirm-dialog'
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ComputerIcon,
  ExternalIcon,
  PhoneIcon,
  RedoIcon,
  UndoIcon,
} from '../../components/icons'
import { ButtonAnchor } from '../../components/links'
import { toast } from '../../components/toaster'
import { BusyLabel, Skeleton } from '../../components/ui'
import { UnsavedChangesGuard } from '../../components/unsaved-changes-guard'
import { pageTitle } from '../../config/app'
import { saveWebsiteSettings, websiteSettingsQuery } from '../../features/website/api'
import { changesOf, useWebsiteEditor } from '../../features/website/editor'
import {
  MAX_BLOCKS,
  blockTypeLabels,
  checkWebsite,
  copyBlock,
  newBlock,
  toPreviewBlock,
} from '../../features/website/model'
import type { Problem } from '../../features/website/model'
import { shortcutOf } from '../../features/website/preview'
import type { FromPreview, ShortcutKey } from '../../features/website/preview'
import { useCan } from '../../lib/auth/auth'
import { isOutdated, withSeen } from '../../lib/crud/seen'
import { loadQuery } from '../../lib/route-loading'
import { m } from '../../lib/text'
import { useIsPhone } from '../../lib/use-is-phone'
import { cn, errorMessage } from '../../lib/utils'
import { AddBlockDialog } from './-components/website-add-block'
import { BlockSettings } from './-components/website-block-settings'
import { BlockList, BlockMenu, VisibleButton, blockButtonId } from './-components/website-blocks'
import type { BlockActions } from './-components/website-blocks'
import { LookSettings } from './-components/website-look'
import { WebsitePreview } from './-components/website-preview'
import type { Device } from './-components/website-preview'

export const Route = createFileRoute('/_app/website')({
  staticData: { wholeScreen: true },
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, websiteSettingsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(m.website()) }] }),
  pendingComponent: WebsiteSkeleton,
  component: WebsitePage,
})

const side = 'w-full shrink-0 overflow-y-auto scroll-pt-16 border-border bg-surface md:w-85'
const settingsId = 'website-settings'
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

function WebsitePage() {
  const { data: settings } = useSuspenseQuery(websiteSettingsQuery)
  const canEdit = useCan('settings.edit')
  const editor = useWebsiteEditor(settings)
  const { page, dirty, setBlocks } = editor
  const save = useMutation(saveWebsiteSettings)
  const phone = useIsPhone()
  const wide = useIsWide()
  const [uploads, setUploads] = useState(0)
  const [tab, setTab] = useState<'blocks' | 'look'>('blocks')
  const [chosen, setChosen] = useState<number | null>(null)
  const [banner, setBanner] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const [scrolls, setScrolls] = useState(0)
  const [device, setDevice] = useState<Device>('computer')
  /** On a phone there's only room for one of the two. */
  const [looking, setLooking] = useState(false)
  /** The place of the block that is being added. */
  const [adding, setAdding] = useState<number | null>(null)
  const [conflict, setConflict] = useState(false)
  /** Someone tried to save: what is wrong shows from then on, until all of it is right. */
  const [checked, setChecked] = useState(false)

  const index = page.blocks.findIndex(({ id }) => id === chosen)
  const block = index < 0 ? undefined : page.blocks[index]
  const problems = checked ? checkWebsite(page).problems : []
  if (checked && problems.length === 0) setChecked(false)
  useEffect(() => (checked ? () => toast.dismiss(WRONG) : undefined), [checked])
  const full = page.blocks.length >= MAX_BLOCKS
  const onUploading = (uploading: boolean) => setUploads((count) => count + (uploading ? 1 : -1))

  /** Opens the settings of a block, at one of its banners. */
  const open = (id: number, blocks = page.blocks, at?: number) => {
    setTab('blocks')
    setChosen(id)
    if (at !== undefined || id !== chosen) {
      setBanner(at ?? blocks.find((one) => one.id === id)?.banners.at(0)?.id ?? null)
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

  const showProblem = ({ block: id, banner: at }: Problem) => {
    setLooking(false)
    const wrong = page.blocks.find((one) => one.id === id)
    if (wrong) {
      openAndScroll(wrong.id, page.blocks, at)
      toast.error(m.website_name_incomplete({ name: blockTypeLabels[wrong.type] }), WRONG)
      goTo(wrongField)
    } else {
      setTab('look')
      toast.error(m.website_look_unreadable(), WRONG)
    }
  }
  const canSave = canEdit && dirty && uploads === 0 && !save.isPending
  const submit = () => {
    if (!canSave) return
    const { input, problems: wrong } = checkWebsite(page)
    setChecked(!input)
    if (!input) {
      showProblem(wrong[0])
      return
    }
    save.mutate(withSeen(changesOf(editor.history, input), editor.history.record), {
      onSuccess: (saved) => {
        editor.onSaved(saved, page)
        toast.success(m.website_saved(), ABOUT)
      },
      onError: (error) => {
        if (isOutdated(error)) setConflict(true)
        else toast.error(m.couldnt_save({ error: errorMessage(error) }), ABOUT)
      },
    })
  }

  const press = (key: ShortcutKey) => {
    if (key === 'save') submit()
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
    if (message.type === 'key') press(message.key)
    else if (message.type === 'add') {
      if (!canEdit || full) return
      const { after } = message
      const place = page.blocks.findIndex((one) => one.id === after)
      setAdding(place < 0 ? page.blocks.length : place + 1)
    } else if (message.type === 'choose') {
      setLooking(false)
      if (message.block === 'look') {
        setChosen(null)
        setTab('look')
      } else open(message.block)
    }
  }

  const { blocks, logoImageId, brandColor, groundColor, fonts } = page
  const look = useMemo(
    () => ({ logo: logoImageId, brandColor, groundColor, fonts }),
    [logoImageId, brandColor, groundColor, fonts],
  )
  const shown = useMemo(() => blocks.filter(({ visible }) => visible).map(toPreviewBlock), [blocks])
  const slides = block?.banners.filter(({ visible }) => visible) ?? []

  const replaces = tab === 'blocks' && !wide && block !== undefined
  const blockSettings = block && (
    <section id={settingsId} aria-label={m.website_block_settings()}>
      <div className="sticky top-0 z-10 flex min-h-12 items-center gap-1 border-b border-border bg-surface px-2">
        {!wide && (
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
            wide && 'pl-2',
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
          banner={banner}
          onBanner={setBanner}
        />
      </div>
    </section>
  )

  return (
    <div data-whole-screen className="flex h-dvh flex-col">
      <header className="flex min-h-14 items-center gap-2 border-b border-border bg-surface px-2 pt-[env(safe-area-inset-top)] sm:px-3">
        <ExitButton />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold">{m.website_home()}</h1>
          <p role="status" className="truncate text-xs text-muted-foreground">
            {!canEdit
              ? m.website_view_only()
              : uploads > 0
                ? m.website_uploading()
                : dirty
                  ? m.website_unsaved()
                  : m.website_no_changes()}
          </p>
        </div>
        {!phone && (
          <SegmentedControl<Device>
            aria-label={m.website_preview_on()}
            value={device}
            onValueChange={(next) => next && setDevice(next)}
          >
            <SegmentedControlIndicator />
            {(
              [
                ['computer', m.website_preview_computer(), <ComputerIcon key="" />],
                ['phone', m.website_preview_phone(), <PhoneIcon key="" />],
              ] as const
            ).map(([value, label, icon]) => (
              <SegmentedControlItem key={value} value={value} aria-label={label} title={label}>
                {icon}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        )}
        <div className="flex flex-1 items-center justify-end gap-1 max-sm:flex-none">
          {settings.webUrl && !phone && (
            <ButtonAnchor
              variant="ghost"
              href={settings.webUrl}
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
              <Button variant="primary" disabled={!canSave} onClick={submit} className="ml-1">
                <BusyLabel busy={save.isPending}>{m.save()}</BusyLabel>
              </Button>
            </>
          )}
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside
          aria-label={m.website_what_to_edit()}
          className={cn(side, 'md:border-r', phone && looking && 'hidden')}
        >
          <div className={cn(replaces && 'hidden')}>
            <Tabs
              value={tab}
              onValueChange={(next) => setTab(next === 'look' ? 'look' : 'blocks')}
              className="sticky top-0 z-10 border-b border-border bg-surface px-3 pt-1"
            >
              <TabsList aria-label={m.website_what_to_edit()} className="border-0">
                <TabsTab value="blocks">{m.website_blocks()}</TabsTab>
                <TabsTab value="look">{m.website_look()}</TabsTab>
              </TabsList>
            </Tabs>
            {tab === 'blocks' ? (
              <BlockList
                blocks={blocks}
                chosen={chosen}
                incomplete={new Set(problems.flatMap((one) => one.block ?? []))}
                onChoose={(id) => {
                  openAndScroll(id)
                  if (!wide) goTo(() => inSettings('h2'))
                }}
                onOver={setOver}
                onReorder={(next) => setBlocks(() => next)}
                onLook={() => setTab('look')}
                actions={canEdit ? actions : undefined}
              />
            ) : (
              <LookSettings
                look={page}
                onChange={editor.setLook}
                onUploading={onUploading}
                readOnly={!canEdit}
              />
            )}
          </div>
          {replaces && blockSettings}
        </aside>
        <main
          className={cn('min-w-0 flex-1 bg-canvas *:max-w-none', phone && !looking && 'hidden')}
        >
          <WebsitePreview
            webUrl={settings.webUrl}
            device={phone ? 'phone' : device}
            look={look}
            blocks={shown}
            chosen={tab === 'blocks' ? chosen : null}
            over={over}
            slide={Math.max(
              0,
              slides.findIndex(({ id }) => id === banner),
            )}
            scrolls={scrolls}
            canAdd={canEdit && !full}
            onMessage={onMessage}
          />
        </main>
        {wide && tab === 'blocks' && (
          <aside aria-label={m.website_block_settings()} className={cn(side, 'border-l')}>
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
            { label: m.edit(), preview: false },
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
            editor.open(settings)
          }}
          onCancel={() => setConflict(false)}
        />
      )}
      <UnsavedChangesGuard dirty={dirty || uploads > 0} saving={save.isPending} />
    </div>
  )
}

function ExitButton() {
  const router = useRouter()
  const canGoBack = useCanGoBack()
  return (
    <Button
      variant="ghost"
      aria-label={m.website_exit()}
      title={m.website_exit()}
      onClick={() => {
        if (canGoBack) router.history.back()
        else void router.navigate({ to: '/' })
      }}
    >
      <ArrowLeftIcon />
    </Button>
  )
}

/** The editor before it knows what is on the page. */
function WebsiteSkeleton() {
  return (
    <div data-whole-screen className="flex h-dvh flex-col">
      <header className="flex min-h-14 items-center gap-2 border-b border-border bg-surface px-2 sm:px-3">
        <ExitButton />
        <h1 className="text-sm font-semibold">{m.website_home()}</h1>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className={cn(side, 'space-y-3 p-4 md:border-r')}>
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <Skeleton key={row} className="h-12" />
          ))}
        </div>
        <div className="flex-1 bg-canvas max-md:hidden" />
      </div>
    </div>
  )
}
