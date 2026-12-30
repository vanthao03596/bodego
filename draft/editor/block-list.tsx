import { Button } from "../../src/components/button";
import { EyeIcon, MoreIcon, PlusIcon } from "../../src/components/icons";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "../../src/components/menu";
import { Grip, Sortable } from "../../src/components/sortable";
import { Badge } from "../../src/components/ui";
import { cn } from "../../src/lib/utils";
import { blockNames } from "../names";
import type { Block } from "../page";
import { problemsOf, summaryOf } from "../texts";
import { EyeOffIcon } from "./icons";
import { BlockPicture } from "./pictures";

export interface BlockActions {
  onToggle: (id: string) => void;
  onCopy: (id: string) => void;
  onRemove: (id: string) => void;
  /** Asks which block to add, to put it at this place. */
  onAdd: (index: number) => void;
}

export function BlockList({
  blocks,
  selected,
  checked,
  onSelect,
  onOver,
  onReorder,
  onLook,
  ...actions
}: BlockActions & {
  blocks: ReadonlyArray<Block>;
  selected: string | null;
  /** Someone tried to save: what is missing shows from then on. */
  checked: boolean;
  onSelect: (id: string) => void;
  onOver: (id: string | null) => void;
  onReorder: (blocks: Array<Block>) => void;
  onLook: () => void;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1 p-3">
      <button
        type="button"
        onClick={onLook}
        className="rounded-md px-3 py-2 text-start text-sm text-muted-foreground hover:bg-muted"
      >
        Đầu trang: logo và menu
      </button>
      <Sortable
        label="Thứ tự các khối"
        items={blocks}
        itemKey={({ id }) => id}
        itemLabel={(block) =>
          `${blockNames[block.type].name}: ${summaryOf(block)}`
        }
        onReorder={onReorder}
        disabled={blocks.length < 2}
        className="grid grid-cols-[minmax(0,1fr)] gap-1 empty:hidden"
        itemClassName="rounded-md bg-surface"
      >
        {(block, index) => {
          const { name } = blockNames[block.type];
          const chosen = block.id === selected;
          const wrong = checked && Object.keys(problemsOf(block)).length > 0;
          return (
            <div
              onPointerEnter={() => onOver(block.id)}
              onPointerLeave={() => onOver(null)}
              className={cn(
                "group flex items-center rounded-md border pr-1",
                chosen
                  ? "border-primary bg-primary-subtle"
                  : "border-transparent hover:bg-muted",
              )}
            >
              <Grip label={`Kéo để đổi chỗ ${name}`} className="shrink-0" />
              <button
                type="button"
                aria-current={chosen || undefined}
                onClick={() => onSelect(block.id)}
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-3 rounded-sm py-2 text-start",
                  !block.visible && "opacity-55",
                )}
              >
                <BlockPicture
                  type={block.type}
                  className="w-11 shrink-0 rounded-xs border border-border-strong"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {name}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {summaryOf(block)}
                  </span>
                </span>
              </button>
              {wrong && <Badge tone="red">Thiếu</Badge>}
              <Button
                variant="ghost"
                size="sm"
                aria-label={block.visible ? `Ẩn ${name}` : `Hiện ${name}`}
                aria-pressed={!block.visible}
                title={
                  block.visible ? "Ẩn khỏi trang chủ" : "Đang ẩn. Bấm để hiện"
                }
                onClick={() => actions.onToggle(block.id)}
                className={cn(
                  "shrink-0",
                  block.visible &&
                    "not-focus-visible:not-group-hover:not-group-focus-within:pointer-fine:opacity-0",
                )}
              >
                {block.visible ? <EyeIcon /> : <EyeOffIcon />}
              </Button>
              <BlockMenu block={block} index={index} {...actions} />
            </div>
          );
        }}
      </Sortable>
      <Button
        variant="ghost"
        onClick={() => actions.onAdd(blocks.length)}
        className="justify-start text-link"
      >
        <PlusIcon />
        Thêm khối
      </Button>
      <p className="border-t border-border px-3 pt-3 text-sm text-muted-foreground">
        Chân trang: liên hệ và chính sách
      </p>
    </div>
  );
}

export function BlockMenu({
  block,
  index,
  onToggle,
  onCopy,
  onRemove,
  onAdd,
}: BlockActions & { block: Block; index: number }) {
  const { name } = blockNames[block.type];
  return (
    <Menu>
      <MenuTrigger
        variant="ghost"
        size="sm"
        aria-label={`Thao tác với ${name}`}
        className="shrink-0"
      >
        <MoreIcon />
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem onSelect={() => onCopy(block.id)}>Nhân đôi</MenuItem>
        <MenuItem onSelect={() => onToggle(block.id)}>
          {block.visible ? "Ẩn khỏi trang chủ" : "Hiện trên trang chủ"}
        </MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={() => onAdd(index)}>Thêm khối phía trên</MenuItem>
        <MenuItem onSelect={() => onAdd(index + 1)}>
          Thêm khối phía dưới
        </MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={() => onRemove(block.id)} className="text-danger">
          Xóa
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
