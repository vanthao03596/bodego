import { categories, collections, products } from "./sample";
import type { Block, Target } from "./page";

export const targetName = ({ kind, slug }: Target) => {
  const among = (
    list: ReadonlyArray<{ title: string; slug?: string; handle?: string }>,
  ) =>
    list.find((one) => (one.slug ?? one.handle) === slug)?.title ?? "chưa chọn";
  switch (kind) {
    case "none":
      return "Không mở gì";
    case "all":
      return "Tất cả sản phẩm";
    case "newest":
      return "Hàng mới";
    case "category":
      return among(categories);
    case "collection":
      return among(collections);
    case "product":
      return among(products);
  }
};

/** What tells a block from another one of its kind. */
export function summaryOf(block: Block) {
  switch (block.type) {
    case "banner": {
      const { slides } = block.settings;
      if (slides.length === 0) return "Chưa có banner";
      const first = slides[0].title || "Chưa có tiêu đề";
      return slides.length > 1 ? `${slides.length} banner: ${first}` : first;
    }
    case "collection":
      return (
        collections.find(({ slug }) => slug === block.settings.slug)?.title ??
        "Chưa chọn"
      );
    case "categories": {
      const { all, slugs } = block.settings;
      return all ? "Tất cả danh mục" : `${slugs.length} danh mục`;
    }
    case "products": {
      const { title, look, count } = block.settings;
      return `${title || "Chưa có tiêu đề"}, ${look === "band" ? 3 : count} sản phẩm`;
    }
    case "picture":
    case "text":
      return block.settings.title || block.settings.body || "Chưa có chữ";
    case "promises":
      return "Tự lấy từ cài đặt";
  }
}

/** What has to be filled in before the block can be saved, by field. */
export function problemsOf(block: Block): Record<string, string> {
  const wrong: Record<string, string> = {};
  switch (block.type) {
    case "banner":
      if (block.settings.slides.length === 0)
        wrong.slides = "Thêm ít nhất một banner, hoặc ẩn khối này.";
      for (const slide of block.settings.slides) {
        if (!slide.imageId)
          wrong[`${slide.id}.imageId`] = "Chọn ảnh cho banner.";
        if (!slide.title.trim()) wrong[`${slide.id}.title`] = "Nhập tiêu đề.";
      }
      break;
    case "collection":
      if (!block.settings.slug) wrong.slug = "Chọn một bộ sưu tập.";
      break;
    case "categories":
      if (!block.settings.all && block.settings.slugs.length === 0)
        wrong.slugs = "Chọn ít nhất một danh mục.";
      break;
    case "products":
      if (!block.settings.title.trim()) wrong.title = "Nhập tiêu đề.";
      if (block.settings.source === "collection" && !block.settings.slug)
        wrong.slug = "Chọn một bộ sưu tập.";
      break;
    case "picture":
      if (!block.settings.imageId) wrong.imageId = "Chọn ảnh.";
      if (!block.settings.title.trim()) wrong.title = "Nhập tiêu đề.";
      break;
    case "text":
      if (!block.settings.title.trim() && !block.settings.body.trim())
        wrong.body = "Nhập tiêu đề hoặc nội dung.";
      break;
    case "promises":
      break;
  }
  return wrong;
}
