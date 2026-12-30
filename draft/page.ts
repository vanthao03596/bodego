import type { Colors, FontPair } from "../src/features/website/look";

/** Where a button or a picture leads. `slug` is of the category, collection or product. */
export interface Target {
  kind: "none" | "all" | "newest" | "category" | "collection" | "product";
  slug: string;
}

export interface Slide {
  id: string;
  layout: "split" | "picture";
  imageId: string | null;
  phoneImageId: string | null;
  title: string;
  body: string;
  button: string;
  target: Target;
}

export interface Settings {
  banner: { slides: Array<Slide> };
  collection: { slug: string };
  categories: { all: boolean; slugs: Array<string> };
  products: {
    title: string;
    source: "popular" | "newest" | "collection";
    slug: string;
    /** A grid of `count`, or three of them on the brand's color. */
    look: "grid" | "band";
    count: 4 | 8 | 12;
  };
  promises: Record<string, never>;
  picture: {
    imageId: string | null;
    side: "left" | "right";
    title: string;
    body: string;
    button: string;
    target: Target;
  };
  text: { title: string; body: string; button: string; target: Target };
}
export type BlockType = keyof Settings;
export type Block = {
  [T in BlockType]: {
    id: string;
    type: T;
    visible: boolean;
    settings: Settings[T];
  };
}[BlockType];
export type BlockOf<T extends BlockType> = Extract<Block, { type: T }>;

export interface Look extends Colors {
  logo: string | null;
  fonts: FontPair;
}
export interface Page {
  blocks: Array<Block>;
  look: Look;
}

/** What the panel tells the website in the frame. */
export type ToPreview = {
  from: "editor";
  page: Page;
  selected: string | null;
  /** Which of the banners of `selected` is being edited. */
  slide: number;
  /** What the mouse is over in the list. */
  over: string | null;
  /** How much smaller the frame is shown. */
  scale: number;
  /** Counts up when the frame should scroll to `selected`. */
  go: number;
};
/** And what the website tells the panel. */
export type FromPreview =
  | { from: "preview"; type: "ready" }
  | { from: "preview"; type: "select"; id: string }
  | { from: "preview"; type: "insert"; index: number }
  | { from: "preview"; type: "key"; key: "undo" | "redo" | "save" };
