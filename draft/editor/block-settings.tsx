import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio";
import {
  Checkbox,
  CheckboxGroup,
  CheckboxIndicator,
} from "@ui-sdk/react/checkbox";
import type { ReactNode } from "react";

import { Button } from "../../src/components/button";
import {
  ErrorText,
  SelectField,
  TextField,
  TextareaField,
} from "../../src/components/form-fields";
import { ChevronRightIcon, PlusIcon } from "../../src/components/icons";
import { Grip, Sortable } from "../../src/components/sortable";
import { Badge } from "../../src/components/ui";
import { cn } from "../../src/lib/utils";
import type { Block, Settings, Slide } from "../page";
import { categories, collections, newSlide } from "../sample";
import { problemsOf, targetName } from "../texts";
import { PictureField, TargetField } from "./fields";

const MOST_SLIDES = 6;

interface FormProps<T> {
  settings: T;
  /** `what` was changed: more typing in the same field is the same step to undo. */
  onChange: (settings: T, what?: string) => void;
  wrong: Record<string, string>;
}

export function BlockSettings({
  block,
  checked,
  slide,
  onSlide,
  onChange,
}: {
  block: Block;
  checked: boolean;
  slide: number;
  onSlide: (index: number) => void;
  onChange: (settings: Block["settings"], what?: string) => void;
}) {
  const shared = { onChange, wrong: checked ? problemsOf(block) : {} };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 p-4">
      {(() => {
        switch (block.type) {
          case "banner":
            return (
              <BannerForm
                settings={block.settings}
                slide={slide}
                onSlide={onSlide}
                {...shared}
              />
            );
          case "collection":
            return <CollectionForm settings={block.settings} {...shared} />;
          case "categories":
            return <CategoriesForm settings={block.settings} {...shared} />;
          case "products":
            return <ProductsForm settings={block.settings} {...shared} />;
          case "picture":
            return <PictureForm settings={block.settings} {...shared} />;
          case "text":
            return <TextForm settings={block.settings} {...shared} />;
          case "promises":
            return <PromisesInfo />;
        }
      })()}
    </div>
  );
}

/** One of a few, all in view. */
function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <span aria-hidden="true" className="text-sm font-medium">
        {label}
      </span>
      <SegmentedControl
        aria-label={label}
        value={value}
        onValueChange={(next) => onChange(next as T)}
        className="flex w-full"
      >
        <SegmentedControlIndicator />
        {options.map((one) => (
          <SegmentedControlItem
            key={one.value}
            value={one.value}
            className="flex-1 justify-center"
          >
            {one.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}

const collectionOptions = (value: string) => [
  ...(value ? [] : [{ value: "", label: "Chọn bộ sưu tập" }]),
  ...collections.map(({ slug, title }) => ({ value: slug, label: title })),
];

function BannerForm({
  settings: { slides },
  onChange,
  wrong,
  slide: open,
  onSlide,
}: FormProps<Settings["banner"]> & {
  slide: number;
  onSlide: (index: number) => void;
}) {
  const set = (id: string, changes: Partial<Slide>, what?: string) =>
    onChange(
      {
        slides: slides.map((one) =>
          one.id === id ? { ...one, ...changes } : one,
        ),
      },
      what && `${id} ${what}`,
    );
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Từ hai banner trở lên, khách vuốt hoặc bấm để xem lần lượt. Banner không
        tự chạy.
      </p>
      <Sortable
        label="Thứ tự banner"
        items={slides}
        itemKey={({ id }) => id}
        itemLabel={({ title }) => title || "Chưa có tiêu đề"}
        onReorder={(next) => {
          const kept = slides[open]?.id;
          onChange({ slides: next });
          onSlide(next.findIndex(({ id }) => id === kept));
        }}
        disabled={slides.length < 2}
        className="grid grid-cols-[minmax(0,1fr)] gap-2 empty:hidden"
        itemClassName="rounded-md border border-border-strong"
      >
        {(slide, index) => {
          const opened = index === open;
          const missing = Object.keys(wrong).some((key) =>
            key.startsWith(`${slide.id}.`),
          );
          return (
            <>
              <div className="flex items-center gap-1 p-1.5">
                {slides.length > 1 && (
                  <Grip
                    label={`Kéo để đổi chỗ ${slide.title || "banner"}`}
                    className="shrink-0"
                  />
                )}
                <button
                  type="button"
                  aria-expanded={opened}
                  onClick={() => onSlide(opened ? -1 : index)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-sm p-1 text-start"
                >
                  <span className="aspect-12/7 w-14 shrink-0 overflow-hidden rounded-xs bg-muted">
                    {slide.imageId && (
                      <img
                        src={`images/${slide.imageId}`}
                        alt=""
                        className="size-full object-cover"
                      />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {slide.title || "Chưa có tiêu đề"}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {targetName(slide.target)}
                    </span>
                  </span>
                  {missing && <Badge tone="red">Thiếu</Badge>}
                  <ChevronRightIcon
                    className={cn(
                      "size-4 shrink-0 transition-[rotate] motion-reduce:transition-none",
                      opened ? "-rotate-90" : "rotate-90",
                    )}
                  />
                </button>
              </div>
              {opened && (
                <div className="grid grid-cols-[minmax(0,1fr)] gap-4 border-t border-border-strong p-3">
                  <Choice
                    label="Kiểu"
                    value={slide.layout}
                    options={[
                      { value: "split", label: "Ảnh kèm chữ" },
                      { value: "picture", label: "Chỉ có ảnh" },
                    ]}
                    onChange={(layout) => set(slide.id, { layout })}
                  />
                  <PictureField
                    label="Ảnh"
                    hint={
                      slide.layout === "picture"
                        ? "Nên dùng 1920 x 800."
                        : "Nên dùng 1500 x 1000."
                    }
                    error={wrong[`${slide.id}.imageId`]}
                    value={slide.imageId}
                    onChange={(imageId) => set(slide.id, { imageId })}
                  />
                  <PictureField
                    label="Ảnh cho điện thoại"
                    hint="Không bắt buộc. Để trống thì dùng ảnh trên."
                    value={slide.phoneImageId}
                    onChange={(phoneImageId) => set(slide.id, { phoneImageId })}
                    className="aspect-4/5 w-24"
                  />
                  <TextField
                    label={
                      slide.layout === "picture" ? "Ảnh nói gì" : "Tiêu đề"
                    }
                    hint={
                      slide.layout === "picture"
                        ? "Cho người dùng trình đọc màn hình và cho Google."
                        : undefined
                    }
                    error={wrong[`${slide.id}.title`]}
                    value={slide.title}
                    maxLength={100}
                    autoComplete="off"
                    onChange={(event) =>
                      set(slide.id, { title: event.target.value }, "title")
                    }
                  />
                  {slide.layout === "split" && (
                    <TextareaField
                      label="Mô tả"
                      rows={2}
                      value={slide.body}
                      maxLength={300}
                      onChange={(event) =>
                        set(slide.id, { body: event.target.value }, "body")
                      }
                    />
                  )}
                  <TargetField
                    value={slide.target}
                    onChange={(target) => set(slide.id, { target })}
                  />
                  {slide.layout === "split" && slide.target.kind !== "none" && (
                    <TextField
                      label="Chữ trên nút"
                      placeholder="Xem ngay"
                      value={slide.button}
                      maxLength={40}
                      autoComplete="off"
                      onChange={(event) =>
                        set(slide.id, { button: event.target.value }, "button")
                      }
                    />
                  )}
                  <Button
                    variant="danger"
                    className="justify-self-start"
                    onClick={() => {
                      onChange({
                        slides: slides.filter(({ id }) => id !== slide.id),
                      });
                      onSlide(-1);
                    }}
                  >
                    Xóa banner này
                  </Button>
                </div>
              )}
            </>
          );
        }}
      </Sortable>
      <ErrorText>{wrong.slides}</ErrorText>
      <Button
        className="justify-self-start"
        disabled={slides.length >= MOST_SLIDES}
        onClick={() => {
          onChange({ slides: [...slides, newSlide()] });
          onSlide(slides.length);
        }}
      >
        <PlusIcon />
        Thêm banner
      </Button>
      {slides.length >= MOST_SLIDES && (
        <p className="text-xs text-muted-foreground">
          Tối đa {MOST_SLIDES} banner.
        </p>
      )}
    </>
  );
}

function CollectionForm({
  settings,
  onChange,
  wrong,
}: FormProps<Settings["collection"]>) {
  return (
    <SelectField
      label="Bộ sưu tập"
      hint="Khối tự lấy tên, hai ảnh của hai sản phẩm bán chạy nhất và giá thấp nhất."
      error={wrong.slug}
      options={collectionOptions(settings.slug)}
      value={settings.slug}
      onValueChange={(slug) => onChange({ slug })}
    />
  );
}

function CategoriesForm({
  settings,
  onChange,
  wrong,
}: FormProps<Settings["categories"]>) {
  return (
    <>
      <RadioGroup
        aria-label="Danh mục nào"
        value={settings.all ? "all" : "some"}
        onValueChange={(next) =>
          onChange({
            all: next === "all",
            slugs:
              settings.slugs.length > 0
                ? settings.slugs
                : categories.map(({ slug }) => slug),
          })
        }
        className="grid gap-3"
      >
        {[
          {
            value: "all",
            label: "Tất cả danh mục",
            hint: "Danh mục thêm sau này cũng tự hiện.",
          },
          {
            value: "some",
            label: "Chọn riêng",
            hint: "Chỉ hiện những danh mục bạn chọn.",
          },
        ].map((one) => (
          <label
            key={one.value}
            htmlFor={`cat-${one.value}`}
            className="flex items-start gap-2 text-sm"
          >
            <Radio id={`cat-${one.value}`} value={one.value} className="mt-0.5">
              <RadioIndicator />
            </Radio>
            <span>
              <span className="font-medium">{one.label}</span>
              <span className="block text-muted-foreground">{one.hint}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
      {!settings.all && (
        <CheckboxGroup
          aria-label="Danh mục"
          className="grid justify-items-start gap-2.5 border-t border-border pt-4"
          value={settings.slugs}
          onValueChange={(slugs) =>
            onChange({
              all: false,
              slugs: categories
                .map(({ slug }) => slug)
                .filter((one) => slugs.includes(one)),
            })
          }
        >
          {categories.map(({ slug, title }) => (
            <label data-slot="label" key={slug} className="gap-2">
              <Checkbox value={slug}>
                <CheckboxIndicator />
              </Checkbox>
              {title}
            </label>
          ))}
        </CheckboxGroup>
      )}
      <ErrorText>{wrong.slugs}</ErrorText>
    </>
  );
}

function ProductsForm({
  settings,
  onChange,
  wrong,
}: FormProps<Settings["products"]>) {
  const set = (changes: Partial<Settings["products"]>, what?: string) =>
    onChange({ ...settings, ...changes }, what);
  return (
    <>
      <TextField
        label="Tiêu đề"
        error={wrong.title}
        value={settings.title}
        maxLength={60}
        autoComplete="off"
        onChange={(event) => set({ title: event.target.value }, "title")}
      />
      <SelectField
        label="Lấy sản phẩm từ"
        options={[
          { value: "popular", label: "Bán chạy nhất" },
          { value: "newest", label: "Mới nhất" },
          { value: "collection", label: "Một bộ sưu tập" },
        ]}
        value={settings.source}
        onValueChange={(source) => set({ source })}
      />
      {settings.source === "collection" && (
        <SelectField
          label="Bộ sưu tập"
          error={wrong.slug}
          options={collectionOptions(settings.slug)}
          value={settings.slug}
          onValueChange={(slug) => set({ slug })}
        />
      )}
      <Choice
        label="Kiểu"
        value={settings.look}
        options={[
          { value: "grid", label: "Lưới" },
          { value: "band", label: "Dải nền đậm" },
        ]}
        onChange={(look) => set({ look })}
      />
      {settings.look === "grid" ? (
        <Choice
          label="Số sản phẩm"
          value={String(settings.count) as "4" | "8" | "12"}
          options={[
            { value: "4", label: "4" },
            { value: "8", label: "8" },
            { value: "12", label: "12" },
          ]}
          onChange={(count) => set({ count: Number(count) as 4 | 8 | 12 })}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Dải nền đậm luôn có 3 sản phẩm, để nổi bật giữa trang.
        </p>
      )}
    </>
  );
}

function PictureForm({
  settings,
  onChange,
  wrong,
}: FormProps<Settings["picture"]>) {
  const set = (changes: Partial<Settings["picture"]>, what?: string) =>
    onChange({ ...settings, ...changes }, what);
  return (
    <>
      <PictureField
        label="Ảnh"
        hint="Nên dùng 1200 x 900."
        error={wrong.imageId}
        value={settings.imageId}
        onChange={(imageId) => set({ imageId })}
        className="aspect-4/3"
      />
      <Choice
        label="Ảnh nằm bên"
        value={settings.side}
        options={[
          { value: "left", label: "Trái" },
          { value: "right", label: "Phải" },
        ]}
        onChange={(side) => set({ side })}
      />
      <Words settings={settings} onChange={set} wrong={wrong} />
    </>
  );
}

function TextForm({ settings, onChange, wrong }: FormProps<Settings["text"]>) {
  return (
    <Words
      settings={settings}
      onChange={(changes, what) => onChange({ ...settings, ...changes }, what)}
      wrong={wrong}
    />
  );
}

/** The title, the text and the button, which two kinds of blocks have. */
function Words({
  settings: { title, body, button, target },
  onChange,
  wrong,
}: {
  settings: Settings["text"];
  onChange: (changes: Partial<Settings["text"]>, what?: string) => void;
  wrong: Record<string, string>;
}): ReactNode {
  return (
    <>
      <TextField
        label="Tiêu đề"
        error={wrong.title}
        value={title}
        maxLength={100}
        autoComplete="off"
        onChange={(event) => onChange({ title: event.target.value }, "title")}
      />
      <TextareaField
        label="Nội dung"
        rows={4}
        error={wrong.body}
        value={body}
        maxLength={600}
        onChange={(event) => onChange({ body: event.target.value }, "body")}
      />
      <TargetField
        label="Nút dẫn tới"
        none="Không có nút"
        value={target}
        onChange={(next) => onChange({ target: next })}
      />
      {target.kind !== "none" && (
        <TextField
          label="Chữ trên nút"
          placeholder="Xem ngay"
          value={button}
          maxLength={40}
          autoComplete="off"
          onChange={(event) =>
            onChange({ button: event.target.value }, "button")
          }
        />
      )}
    </>
  );
}

function PromisesInfo() {
  return (
    <>
      <p className="text-sm">
        Khối này tự lấy từ cài đặt của shop, nên luôn khớp với những gì khách
        được áp dụng lúc đặt hàng.
      </p>
      <dl className="grid gap-3 text-sm">
        {[
          ["Phí và thời gian giao", "Cài đặt > Vận chuyển"],
          ["Số ngày đổi trả", "Cài đặt > Đổi trả"],
          ["Cách thanh toán", "Cài đặt > Thanh toán"],
        ].map(([what, where]) => (
          <div key={what}>
            <dt className="font-medium">{what}</dt>
            <dd className="text-muted-foreground">{where}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
