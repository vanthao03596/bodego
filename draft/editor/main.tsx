import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Tabs, TabsList, TabsTab } from "@ui-sdk/react/tabs";
import {
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";

import "@fontsource/be-vietnam-pro/500.css";
import "@fontsource/lora/500.css";
import "@fontsource/nunito/700.css";
import "@fontsource/playfair-display/500.css";
import "@fontsource/wix-madefor-display/500.css";
import { Button } from "../../src/components/button";
import { ConfirmDialog } from "../../src/components/confirm-dialog";
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  EyeIcon,
} from "../../src/components/icons";
import { luminance, tooClose } from "../../src/features/website/look";
import { cn } from "../../src/lib/utils";
import { blockNames } from "../names";
import type { FromPreview } from "../page";
import { firstPage } from "../sample";
import { problemsOf } from "../texts";
import { AddDialog } from "./add-dialog";
import { BlockList, BlockMenu } from "./block-list";
import type { BlockActions } from "./block-list";
import { BlockSettings } from "./block-settings";
import "./editor.css";
import { PreviewFrame } from "./frame";
import type { Device } from "./frame";
import {
  ComputerIcon,
  EyeOffIcon,
  PhoneIcon,
  RedoIcon,
  UndoIcon,
} from "./icons";
import { LookSettings } from "./look-settings";
import { usePage } from "./state";
import { Toaster, toast } from "./toaster";

function useMedia(query: string) {
  return useSyncExternalStore(
    (listener) => {
      const list = matchMedia(query);
      list.addEventListener("change", listener);
      return () => list.removeEventListener("change", listener);
    },
    () => matchMedia(query).matches,
  );
}

type Tab = "blocks" | "look";

function Editor() {
  const editor = usePage(firstPage);
  const { page, dirty } = editor;
  /** Room for the list and the settings beside each other. */
  const wide = useMedia("(min-width: 1440px)");
  const small = useMedia("(max-width: 767px)");
  const [tab, setTab] = useState<Tab>("blocks");
  const [chosen, setChosen] = useState<string | null>(null);
  const [slide, setSlide] = useState(0);
  const [over, setOver] = useState<string | null>(null);
  const [go, setGo] = useState(0);
  const [device, setDevice] = useState<Device>(small ? "phone" : "computer");
  /** On a phone there's only room for one of the two. */
  const [looking, setLooking] = useState(false);
  const [adding, setAdding] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [checked, setChecked] = useState(false);

  const index = page.blocks.findIndex(({ id }) => id === chosen);
  const block = page.blocks.at(index < 0 ? page.blocks.length : index);

  const select = (id: string) => {
    if (id !== chosen) setSlide(0);
    setTab("blocks");
    setChosen(id);
    setGo((count) => count + 1);
  };
  const actions: BlockActions = {
    onToggle: editor.toggle,
    onCopy: (id) => select(editor.copy(id)),
    onRemove: (id) => {
      if (id === chosen) setChosen(null);
      editor.remove(id);
      toast.success("Đã xóa khối. Bấm Hoàn tác nếu lỡ tay.");
    },
    onAdd: setAdding,
  };
  const save = () => {
    const wrong = page.blocks.find(
      (one) => Object.keys(problemsOf(one)).length > 0,
    );
    setChecked(Boolean(wrong));
    if (
      !wrong &&
      (tooClose(page.look) || luminance(page.look.groundColor) < 0.7)
    ) {
      setTab("look");
      setLooking(false);
      toast.error("Màu này làm trang khó đọc. Chọn màu khác rồi lưu.");
      return;
    }
    if (wrong) {
      select(wrong.id);
      setLooking(false);
      const field = Object.keys(problemsOf(wrong))[0];
      if (wrong.type === "banner")
        setSlide(
          wrong.settings.slides.findIndex(({ id }) =>
            field.startsWith(`${id}.`),
          ),
        );
      toast.error(`Khối ${blockNames[wrong.type].name} còn thiếu thông tin.`);
      return;
    }
    if (!dirty) return;
    editor.save();
    toast.success("Đã lưu. Khách thấy trang chủ mới sau vài giây.");
  };

  const press = (key: "undo" | "redo" | "save") => {
    if (key === "save") save();
    else editor[key]();
  };
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if ((!event.ctrlKey && !event.metaKey) || adding !== null || leaving)
      return;
    const letter = event.key.toLowerCase();
    if (letter === "s") press("save");
    else if (letter === "y" || (letter === "z" && event.shiftKey))
      press("redo");
    else if (letter === "z") press("undo");
    else return;
    event.preventDefault();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const onMessage = (message: FromPreview) => {
    if (message.type === "key") press(message.key);
    else if (message.type === "insert") setAdding(message.index);
    else if (message.type === "select") {
      setLooking(false);
      if (message.id === "look") setTab("look");
      else {
        if (message.id !== chosen) setSlide(0);
        setTab("blocks");
        setChosen(message.id);
      }
    }
  };

  const settings = block && (
    <>
      <div className="sticky top-0 z-10 flex min-h-12 items-center gap-1 border-b border-border bg-surface px-2">
        {!wide && (
          <Button
            variant="ghost"
            size="sm"
            aria-label="Về danh sách khối"
            onClick={() => setChosen(null)}
          >
            <ChevronLeftIcon />
          </Button>
        )}
        <h2
          className={cn(
            "min-w-0 flex-1 truncate text-sm font-semibold",
            wide && "pl-2",
          )}
        >
          {blockNames[block.type].name}
        </h2>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={!block.visible}
          aria-label={block.visible ? "Ẩn khối này" : "Hiện khối này"}
          title={block.visible ? "Ẩn khỏi trang chủ" : "Đang ẩn. Bấm để hiện"}
          onClick={() => editor.toggle(block.id)}
        >
          {block.visible ? <EyeIcon /> : <EyeOffIcon />}
        </Button>
        <BlockMenu block={block} index={index} {...actions} />
      </div>
      {!block.visible && (
        <p className="border-b border-border bg-muted px-4 py-2.5 text-sm">
          Khối đang ẩn: khách không thấy, nội dung vẫn còn.
        </p>
      )}
      <BlockSettings
        key={block.id}
        block={block}
        checked={checked}
        slide={slide}
        onSlide={setSlide}
        onChange={(next, what) => editor.setSettings(block.id, next, what)}
      />
    </>
  );
  const drilled = tab === "blocks" && !wide && block !== undefined;

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex min-h-14 items-center gap-2 border-b border-border bg-surface px-2 sm:px-3">
        <Button
          variant="ghost"
          aria-label="Thoát"
          onClick={() =>
            dirty
              ? setLeaving(true)
              : toast.success("Bản thật sẽ về trang quản trị.")
          }
        >
          <ArrowLeftIcon />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold">Trang chủ</h1>
          <p role="status" className="truncate text-xs text-muted-foreground">
            {dirty ? "Có thay đổi chưa lưu" : "Đã lưu"}
          </p>
        </div>
        {!small && (
          <SegmentedControl
            aria-label="Xem trên"
            value={device}
            onValueChange={(next) => setDevice(next as Device)}
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem
              value="computer"
              aria-label="Máy tính"
              title="Máy tính"
            >
              <ComputerIcon />
            </SegmentedControlItem>
            <SegmentedControlItem
              value="phone"
              aria-label="Điện thoại"
              title="Điện thoại"
            >
              <PhoneIcon />
            </SegmentedControlItem>
          </SegmentedControl>
        )}
        <div className="flex flex-1 items-center justify-end gap-1 max-sm:flex-none">
          <Button
            variant="ghost"
            aria-label="Hoàn tác"
            title="Hoàn tác (Ctrl+Z)"
            disabled={!editor.canUndo}
            onClick={editor.undo}
          >
            <UndoIcon />
          </Button>
          <Button
            variant="ghost"
            aria-label="Làm lại"
            title="Làm lại (Ctrl+Shift+Z)"
            disabled={!editor.canRedo}
            onClick={editor.redo}
          >
            <RedoIcon />
          </Button>
          <Button
            variant="primary"
            disabled={!dirty}
            onClick={save}
            className="ml-1"
          >
            Lưu
          </Button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside
          aria-label="Sửa trang chủ"
          className={cn(
            "relative w-full shrink-0 overflow-y-auto border-r border-border bg-surface md:w-85",
            small && looking && "hidden",
          )}
        >
          <div className={drilled ? "hidden" : ""}>
            <Tabs
              value={tab}
              onValueChange={(next) => setTab(next as Tab)}
              className="sticky top-0 z-10 border-b border-border bg-surface px-3 pt-1"
            >
              <TabsList aria-label="Sửa gì" className="border-0">
                <TabsTab value="blocks">Khối</TabsTab>
                <TabsTab value="look">Màu, font, logo</TabsTab>
              </TabsList>
            </Tabs>
            {tab === "blocks" ? (
              <BlockList
                blocks={page.blocks}
                selected={chosen}
                checked={checked}
                onSelect={select}
                onOver={setOver}
                onReorder={(blocks) => editor.setBlocks(blocks)}
                onLook={() => setTab("look")}
                {...actions}
              />
            ) : (
              <LookSettings look={page.look} onChange={editor.setLook} />
            )}
          </div>
          {drilled && settings}
        </aside>
        <main
          className={cn(
            "min-w-0 flex-1 bg-canvas",
            small && !looking && "hidden",
          )}
        >
          <PreviewFrame
            page={page}
            selected={tab === "blocks" ? chosen : null}
            slide={slide}
            over={over}
            go={go}
            device={small ? "phone" : device}
            onMessage={onMessage}
          />
        </main>
        {wide && tab === "blocks" && (
          <aside
            aria-label="Cài đặt của khối"
            className="w-85 shrink-0 overflow-y-auto border-l border-border bg-surface"
          >
            {settings ?? (
              <p className="p-6 text-sm text-muted-foreground">
                Chọn một khối trong danh sách, hoặc bấm thẳng vào trang, để sửa
                nội dung của nó.
              </p>
            )}
          </aside>
        )}
      </div>
      {small && (
        <nav
          aria-label="Sửa hay xem"
          className="grid grid-cols-2 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]"
        >
          {[
            { label: "Sửa", on: !looking, look: false },
            { label: "Xem trước", on: looking, look: true },
          ].map(({ label, on, look }) => (
            <button
              key={label}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setLooking(look);
                if (look) setGo((count) => count + 1);
              }}
              className={cn(
                "min-h-12 border-t-2 text-sm font-medium",
                on
                  ? "border-primary text-link"
                  : "border-transparent text-muted-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      {adding !== null && (
        <AddDialog
          onPick={(type) => {
            const id = editor.insert(type, adding);
            setAdding(null);
            setLooking(false);
            select(id);
          }}
          onClose={() => setAdding(null)}
        />
      )}
      {leaving && (
        <ConfirmDialog
          title="Bỏ thay đổi chưa lưu?"
          description="Trang chủ của khách vẫn như lần lưu trước."
          confirmLabel="Bỏ thay đổi"
          cancelLabel="Ở lại"
          onConfirm={() => {
            editor.reset();
            setChosen(null);
            setLeaving(false);
          }}
          onCancel={() => setLeaving(false)}
        />
      )}
      <Toaster />
    </div>
  );
}

const root = document.getElementById("app");
if (root) createRoot(root).render(<Editor />);
