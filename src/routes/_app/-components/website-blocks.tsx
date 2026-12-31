import { Button } from '../../../components/button'
import { EyeIcon, EyeOffIcon, MoreIcon, PlusIcon } from '../../../components/icons'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../../components/menu'
import { Grip, Sortable } from '../../../components/sortable'
import { Badge } from '../../../components/ui'
import { MAX_BLOCKS, blockSummary, blockTypeLabels } from '../../../features/website/model'
import type { BlockForm } from '../../../features/website/model'
import { counted } from '../../../lib/format'
import { m } from '../../../lib/text'
import { cn } from '../../../lib/utils'
import { BlockPicture } from './website-block-picture'

/** What can be done with a block, by its id. */
export interface BlockActions {
  onToggle: (id: number) => void
  onCopy: (id: number) => void
  onRemove: (id: number) => void
  /** Asks which kind to add, to put it at this place. */
  onAdd: (index: number) => void
}

/** The button that opens a block, to put the focus there from elsewhere. */
export const blockButtonId = (id: number) => `website-block-${id}`

/** The page as a list, from top to bottom. */
export function BlockList({
  blocks,
  chosen,
  incomplete,
  onChoose,
  onOver,
  onReorder,
  top,
  onTop,
  actions,
}: {
  blocks: ReadonlyArray<BlockForm>
  chosen: number | null
  /** The ids of those that can't be saved like this. */
  incomplete: ReadonlySet<number>
  onChoose: (id: number) => void
  onOver: (id: number | null) => void
  onReorder: (blocks: Array<BlockForm>) => void
  /** What is above the blocks, and a click on it. */
  top: string
  onTop: () => void
  /** None for people who may only look. */
  actions: BlockActions | undefined
}) {
  const full = blocks.length >= MAX_BLOCKS
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1 p-3">
      <button
        type="button"
        onClick={onTop}
        className="rounded-md px-3 py-2 text-start text-sm text-muted-foreground hover:bg-muted pointer-coarse:py-3"
      >
        {top}
      </button>
      <Sortable
        label={m.website_order_of_blocks()}
        items={blocks}
        itemKey={({ id }) => String(id)}
        itemLabel={(block) => `${blockTypeLabels[block.type]}: ${blockSummary(block)}`}
        onReorder={onReorder}
        disabled={!actions || blocks.length < 2}
        className="grid grid-cols-[minmax(0,1fr)] gap-1 empty:hidden"
        itemClassName="rounded-md bg-surface"
      >
        {(block, index) => {
          const { id, type, visible } = block
          const name = blockTypeLabels[type]
          return (
            <div
              onPointerEnter={() => onOver(id)}
              onPointerLeave={() => onOver(null)}
              className={cn(
                'group flex items-center rounded-md border pr-1',
                id === chosen
                  ? 'border-primary bg-primary-subtle'
                  : 'border-transparent hover:bg-muted',
              )}
            >
              {actions && <Grip label={m.drag_name({ name })} className="shrink-0" />}
              <button
                id={blockButtonId(id)}
                type="button"
                aria-current={id === chosen || undefined}
                onClick={() => onChoose(id)}
                className={cn(
                  'flex min-w-0 flex-1 items-center gap-3 rounded-sm py-2 text-start',
                  !actions && 'pl-3',
                  !visible && 'opacity-55',
                )}
              >
                <BlockPicture
                  type={type}
                  className="w-11 shrink-0 rounded-xs border border-border-strong"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {blockSummary(block)}
                  </span>
                </span>
              </button>
              {incomplete.has(id) && <Badge tone="red">{m.website_incomplete()}</Badge>}
              {actions ? (
                <>
                  <VisibleButton
                    block={block}
                    onToggle={actions.onToggle}
                    className={cn(
                      'shrink-0',
                      visible &&
                        'not-focus-visible:not-group-hover:not-group-focus-within:pointer-fine:opacity-0',
                    )}
                  />
                  <BlockMenu block={block} index={index} full={full} {...actions} />
                </>
              ) : (
                !visible && <Badge>{m.website_hidden()}</Badge>
              )}
            </div>
          )
        }}
      </Sortable>
      {actions && (
        <Button
          variant="ghost"
          disabled={full}
          onClick={() => actions.onAdd(blocks.length)}
          className="justify-start text-link"
        >
          <PlusIcon />
          {m.website_add_block()}
        </Button>
      )}
      {full && (
        <p className="px-3 text-xs text-muted-foreground">
          {m.website_most_blocks({ max: counted(MAX_BLOCKS) })}
        </p>
      )}
      <p className="border-t border-border px-3 pt-3 text-sm text-muted-foreground">
        {m.website_footer()}
      </p>
    </div>
  )
}

export function VisibleButton({
  block: { id, type, visible },
  onToggle,
  className,
}: Pick<BlockActions, 'onToggle'> & { block: BlockForm; className?: string }) {
  const name = blockTypeLabels[type]
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={visible ? m.website_hide_name({ name }) : m.website_show_name({ name })}
      title={visible ? m.website_hide() : m.website_show()}
      onClick={() => onToggle(id)}
      className={className}
    >
      {visible ? <EyeIcon /> : <EyeOffIcon />}
    </Button>
  )
}

export function BlockMenu({
  block: { id, type, visible },
  index,
  full,
  onToggle,
  onCopy,
  onRemove,
  onAdd,
}: BlockActions & {
  block: BlockForm
  index: number
  /** There are as many blocks as there can be. */
  full: boolean
}) {
  return (
    <Menu>
      <MenuTrigger
        variant="ghost"
        size="sm"
        aria-label={m.actions_for({ name: blockTypeLabels[type] })}
        className="shrink-0"
      >
        <MoreIcon />
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem disabled={full} onSelect={() => onCopy(id)}>
          {m.roles_duplicate()}
        </MenuItem>
        <MenuItem onSelect={() => onToggle(id)}>
          {visible ? m.website_hide() : m.website_show()}
        </MenuItem>
        <MenuSeparator />
        <MenuItem disabled={full} onSelect={() => onAdd(index)}>
          {m.website_add_above()}
        </MenuItem>
        <MenuItem disabled={full} onSelect={() => onAdd(index + 1)}>
          {m.website_add_below()}
        </MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={() => onRemove(id)} className="text-danger">
          {m.delete()}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
