import type { BlockType } from "./page";

export const blockNames: Record<BlockType, { name: string; about: string }> = {
  banner: {
    name: "Banner",
    about: "Ảnh lớn kèm chữ và nút, một hay nhiều slide",
  },
  collection: {
    name: "Bộ sưu tập nổi bật",
    about: "Một bộ sưu tập với hai ảnh lớn",
  },
  categories: { name: "Danh mục", about: "Ô ảnh dẫn tới từng danh mục" },
  products: {
    name: "Sản phẩm",
    about: "Bán chạy, hàng mới hoặc một bộ sưu tập",
  },
  picture: {
    name: "Ảnh kèm chữ",
    about: "Kể chuyện: ảnh một bên, chữ một bên",
  },
  text: { name: "Đoạn chữ", about: "Lời chào, thông báo, giới thiệu ngắn" },
  promises: { name: "Cam kết", about: "Giao hàng, đổi trả và thanh toán" },
};
export const blockTypes = Object.keys(blockNames) as Array<BlockType>;
