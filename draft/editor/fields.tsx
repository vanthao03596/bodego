import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxGroupLabel,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxTrigger,
} from "@ui-sdk/react/combobox";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { useId, useState } from "react";

import { Button } from "../../src/components/button";
import { ErrorText, LabelledField } from "../../src/components/form-fields";
import { ImagesIcon } from "../../src/components/icons";
import { cn } from "../../src/lib/utils";
import type { Target } from "../page";
import { categories, collections, library, products } from "../sample";
import { targetName } from "../texts";

const src = (id: string) => `images/${id}`;

export function PictureField({
  label,
  hint,
  error,
  value,
  onChange,
  className = "aspect-3/2",
  fit = "object-cover",
}: {
  label: string;
  hint?: string;
  error?: string;
  value: string | null;
  onChange: (id: string | null) => void;
  className?: string;
  fit?: "object-cover" | "object-contain p-2";
}) {
  const id = useId();
  const [picking, setPicking] = useState(false);
  return (
    <div
      role="group"
      aria-labelledby={id}
      className="grid content-start gap-1.5"
    >
      <span id={id} className="text-sm font-medium">
        {label}
      </span>
      {value ? (
        <div className="flex items-start gap-3">
          <button
            type="button"
            aria-label={`Đổi ảnh: ${label}`}
            onClick={() => setPicking(true)}
            className={cn(
              "w-32 shrink-0 overflow-hidden rounded-md border border-input bg-muted",
              className,
            )}
          >
            <img src={src(value)} alt="" className={cn("size-full", fit)} />
          </button>
          <div className="grid gap-2">
            <Button onClick={() => setPicking(true)}>Đổi ảnh</Button>
            <Button variant="ghost" onClick={() => onChange(null)}>
              Bỏ ảnh
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setPicking(true)}
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-md border border-dashed bg-surface px-3 py-6 text-sm font-medium hover:bg-muted",
            error ? "border-danger" : "border-input",
          )}
        >
          <ImagesIcon />
          Chọn ảnh
        </button>
      )}
      {error ? (
        <ErrorText>{error}</ErrorText>
      ) : (
        hint && <p className="text-xs text-muted-foreground">{hint}</p>
      )}
      {picking && (
        <LibraryDialog
          value={value}
          onPick={(next) => {
            onChange(next);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}

/** Stands in for the media library's own dialog, which needs the API. */
function LibraryDialog({
  value,
  onPick,
  onClose,
}: {
  value: string | null;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogBackdrop />
      <DialogContent className="flex max-h-[min(40rem,calc(100dvh-2rem))] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogTitle className="border-b border-border px-card py-3.5">
          Chọn ảnh
        </DialogTitle>
        <div className="min-h-0 flex-1 overflow-y-auto p-card">
          <p className="mb-4 text-sm text-muted-foreground">
            Bản thật mở thư viện ảnh vừa làm xong: có thư mục, ô tìm và nút tải
            lên.
          </p>
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5">
            {library.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  aria-label={id.replace(".webp", "")}
                  aria-pressed={id === value}
                  onClick={() => onPick(id)}
                  className="relative block aspect-square w-full overflow-hidden rounded-md border border-border-strong bg-muted aria-pressed:border-primary aria-pressed:ring-2 aria-pressed:ring-ring"
                >
                  <img
                    src={src(id)}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover"
                  />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <footer className="flex justify-end border-t border-border px-4 py-3">
          <DialogClose>Hủy</DialogClose>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

const kinds = [
  { label: "Danh mục", kind: "category" as const, items: categories },
  { label: "Bộ sưu tập", kind: "collection" as const, items: collections },
  {
    label: "Sản phẩm",
    kind: "product" as const,
    items: products.map(({ handle, title }) => ({ slug: handle, title })),
  },
];
const read = (text: string): Target => {
  const [kind, slug = ""] = text.split(":");
  return { kind: kind as Target["kind"], slug };
};

/** One box for every place that a button can lead to. */
export function TargetField({
  label = "Bấm vào thì mở",
  none = "Không mở gì",
  value,
  onChange,
}: {
  label?: string;
  /** What to call leading nowhere. */
  none?: string;
  value: Target;
  onChange: (target: Target) => void;
}) {
  const nameOf = (target: Target) =>
    target.kind === "none" ? none : targetName(target);
  const item = (target: Target) => (
    <ComboboxItem
      key={`${target.kind}:${target.slug}`}
      value={`${target.kind}:${target.slug}`}
      label={nameOf(target)}
    >
      {nameOf(target)}
      <ComboboxItemIndicator />
    </ComboboxItem>
  );
  return (
    <LabelledField label={label}>
      <Combobox
        value={`${value.kind}:${value.slug}`}
        onValueChange={(next) => {
          if (typeof next === "string") onChange(read(next));
        }}
        itemToLabel={(one: string) => nameOf(read(one))}
      >
        <div className="relative items-center">
          <ComboboxInput
            placeholder="Tìm sản phẩm, danh mục, bộ sưu tập"
            className="pr-9"
          />
          <ComboboxTrigger aria-label="Mở danh sách" />
        </div>
        <ComboboxContent>
          <ComboboxEmpty>Không tìm thấy.</ComboboxEmpty>
          <ComboboxList>
            {(["none", "all", "newest"] as const).map((kind) =>
              item({ kind, slug: "" }),
            )}
            {kinds.map(({ label: name, kind, items }) => (
              <ComboboxGroup key={kind}>
                <ComboboxGroupLabel className="px-2 pt-2.5 pb-1 text-xs font-medium text-muted-foreground">
                  {name}
                </ComboboxGroupLabel>
                {items.map(({ slug }) => item({ kind, slug }))}
              </ComboboxGroup>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </LabelledField>
  );
}
