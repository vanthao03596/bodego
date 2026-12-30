import type { Block, BlockType, Page, Settings } from "./page";

/** A made-up shop. In the real thing all of this comes from the API. */

const paints: Record<string, [label: string, hex: string]> = {
  trang: ["Trắng ngà", "#efe9dc"],
  be: ["Be", "#cdb892"],
  xanh: ["Xanh rêu", "#8a9a7b"],
  dat: ["Đất nung", "#b5694a"],
  cham: ["Chàm", "#3a4a72"],
  den: ["Than", "#3c3d42"],
  hong: ["Hồng tro", "#cf9d94"],
  nau: ["Nâu", "#7b5a41"],
};
const product = (
  id: number,
  handle: string,
  title: string,
  price: number,
  images: string,
  before: number | null = null,
) => {
  const [kind, ...colors] = images.split(" ");
  return {
    id,
    handle,
    title,
    price,
    compareAtPrice: before,
    ranges: false,
    imageId: `${kind}-${colors[0]}.webp`,
    nextImageId: null,
    imageAlt: "",
    colorOption: { label: "Màu", display: "color" as const },
    colors: colors.map((name) => ({
      name,
      label: paints[name][0],
      hex: paints[name][1],
      hex2: null,
      imageId: `${kind}-${name}.webp`,
      nextImageId: null,
      soldOut: false,
    })),
    soldOut: false,
    photos: colors.length,
    options: 2,
  };
};
export const products = [
  product(
    1,
    "ao-so-mi-linen-coc-tay",
    "Áo sơ mi linen cộc tay",
    390_000,
    "somi trang xanh dat",
  ),
  product(
    2,
    "dam-linen-co-tim",
    "Đầm linen cổ tim",
    690_000,
    "dam cham hong",
    790_000,
  ),
  product(
    3,
    "quan-linen-ong-suong",
    "Quần linen ống suông",
    490_000,
    "quan be den nau",
  ),
  product(
    4,
    "ao-so-mi-linen-dai-tay",
    "Áo sơ mi linen dài tay",
    450_000,
    "dai cham trang be",
  ),
  product(
    5,
    "chan-vay-linen-xep-ly",
    "Chân váy linen xếp ly",
    420_000,
    "vay dat den",
  ),
  product(
    6,
    "quan-short-linen",
    "Quần short linen",
    290_000,
    "short xanh be",
    350_000,
  ),
  product(
    7,
    "ao-so-mi-linen-co-tau",
    "Áo sơ mi linen cổ tàu",
    420_000,
    "somi dat trang",
  ),
  product(
    8,
    "dam-linen-hai-day",
    "Đầm linen hai dây",
    590_000,
    "dam hong cham",
  ),
  product(
    9,
    "quan-linen-lung-thun",
    "Quần linen lưng thun",
    450_000,
    "quan nau be",
  ),
  product(
    10,
    "ao-khoac-linen-mong",
    "Áo khoác linen mỏng",
    650_000,
    "dai be cham",
  ),
  product(
    11,
    "chan-vay-linen-dai",
    "Chân váy linen dài",
    460_000,
    "vay den dat",
  ),
  product(
    12,
    "quan-short-linen-tui-hop",
    "Quần short linen túi hộp",
    330_000,
    "short be xanh",
  ),
];
export const categories = [
  { slug: "ao", title: "Áo", imageId: "somi-xanh.webp" },
  { slug: "quan", title: "Quần", imageId: "quan-be.webp" },
  { slug: "dam", title: "Đầm", imageId: "dam-hong.webp" },
  { slug: "chan-vay", title: "Chân váy", imageId: "vay-dat.webp" },
];
export const collections = [
  { slug: "linen-mua-he", title: "Linen mùa hè", imageId: "somi-trang.webp" },
  { slug: "di-lam", title: "Đồ đi làm", imageId: "dai-cham.webp" },
  { slug: "duoi-400k", title: "Dưới 400.000đ", imageId: "short-xanh.webp" },
];
const inCollection: Record<string, Array<number>> = {
  "linen-mua-he": [1, 8, 6, 12, 7, 5],
  "di-lam": [4, 3, 11, 10, 9],
  "duoi-400k": [1, 6, 12],
};
export function productsOf({
  source,
  slug,
}: Pick<Settings["products"], "source" | "slug">) {
  if (source === "popular") return products;
  if (source === "newest") return products.toReversed();
  return (inCollection[slug] ?? []).flatMap((id) =>
    products.filter((one) => one.id === id),
  );
}
/** What the media library has, besides the photos of the products. */
export const pictures = ["rao-1.webp", "rao-2.webp", "vai.webp"];
export const library = [
  ...pictures,
  ...new Set(
    products.flatMap(({ colors }) => colors.map(({ imageId }) => imageId)),
  ),
  "logo.webp",
];

let last = 0;
export const newId = () => `k${++last}`;

const all = { kind: "all", slug: "" } as const;
export const newSlide = (): Settings["banner"]["slides"][number] => ({
  id: newId(),
  layout: "split",
  imageId: null,
  phoneImageId: null,
  title: "",
  body: "",
  button: "",
  target: all,
});
/** A new block already shows something, so that nobody starts with an empty box. */
const fresh: { [T in BlockType]: () => Settings[T] } = {
  banner: () => ({
    slides: [
      {
        ...newSlide(),
        title: "Tiêu đề banner",
        body: "Một câu ngắn về sản phẩm hoặc ưu đãi.",
      },
    ],
  }),
  collection: () => ({ slug: "linen-mua-he" }),
  categories: () => ({ all: true, slugs: [] }),
  products: () => ({
    title: "Bán chạy",
    source: "popular",
    slug: "",
    look: "grid",
    count: 4,
  }),
  promises: () => ({}),
  picture: () => ({
    imageId: null,
    side: "left",
    title: "Câu chuyện của shop",
    body: "Kể ngắn về chất liệu, xưởng may hoặc cách shop chọn hàng.",
    button: "",
    target: { kind: "none", slug: "" },
  }),
  text: () => ({
    title: "Tiêu đề",
    body: "Viết một đoạn ngắn cho khách.",
    button: "",
    target: { kind: "none", slug: "" },
  }),
};
export const newBlock = (type: BlockType): Block =>
  ({ id: newId(), type, visible: true, settings: fresh[type]() }) as Block;

const block = <T extends BlockType>(type: T, settings: Settings[T]) =>
  ({ id: newId(), type, visible: true, settings }) as Block;

export const firstPage: Page = {
  look: {
    logo: null,
    brandColor: "#2b3a63",
    groundColor: "#f3f1ec",
    fonts: "modern",
  },
  blocks: [
    block("banner", {
      slides: [
        {
          ...newSlide(),
          imageId: "rao-1.webp",
          title: "Linen cho ngày nắng",
          body: "Áo sơ mi dệt thưa, giặt là mềm, mặc mát cả ngày.",
          target: { kind: "collection", slug: "linen-mua-he" },
        },
        {
          ...newSlide(),
          imageId: "rao-2.webp",
          title: "Đầm mới về",
          body: "Ba màu, may tại xưởng ở Hội An.",
          button: "Xem đầm",
          target: { kind: "category", slug: "dam" },
        },
      ],
    }),
    block("categories", { all: true, slugs: [] }),
    block("products", {
      title: "Bán chạy",
      source: "popular",
      slug: "",
      look: "grid",
      count: 8,
    }),
    block("picture", {
      imageId: "vai.webp",
      side: "right",
      title: "Vải dệt ở Nam Định",
      body: "Linen được dệt, nhuộm và giặt trước khi may, nên áo không co và không cứng trong lần mặc đầu.",
      button: "Xem tất cả sản phẩm",
      target: { kind: "all", slug: "" },
    }),
    block("products", {
      title: "Hàng mới",
      source: "newest",
      slug: "",
      look: "band",
      count: 4,
    }),
    block("promises", {}),
  ],
};
