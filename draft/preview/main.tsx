import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import { CartProvider } from "../../storefront/src/components/cart-provider";
import { Footer } from "../../storefront/src/components/footer";
import { Header } from "../../storefront/src/components/header";
import { lookStyles } from "../../storefront/src/lib/look";
import type { Shop } from "../../storefront/src/lib/shop";
import { overwriteGetLocale } from "../../storefront/src/paraglide/runtime";
import type { Site } from "../../storefront/src/server/env.server";
import { blockNames } from "../names";
import type { FromPreview, ToPreview } from "../page";
import { categories, collections } from "../sample";
import { BlockView } from "./blocks";
import "./preview.css";
import { ShopContext } from "./use-shop";

overwriteGetLocale(() => "vi");

const site: Site = {
  name: "Tiệm Linen",
  description: "",
  url: "",
  hero: "",
  phone: "0905 123 456",
  zalo: "",
  email: "chao@tiemlinen.example",
  business: "",
  taxCode: "",
  address: "Hội An, Đà Nẵng",
};
const shopWith = (look: Shop["look"]): Shop => ({
  country: "VN",
  language: "vi",
  locale: "vi-VN",
  currency: "VND",
  currencyDigits: 0,
  taxName: "VAT",
  taxIncluded: true,
  taxAdded: false,
  timezone: "Asia/Ho_Chi_Minh",
  dateFormat: "dd/MM/yyyy",
  timeFormat: "24h",
  paymentMethods: ["cod", "bank_transfer"],
  payWithin: 0,
  returnDays: 30,
  returnsOnline: true,
  emails: false,
  categories,
  collections,
  deliveries: [
    {
      name: "Giao thường",
      price: 30_000,
      freeFrom: 500_000,
      minDays: 2,
      maxDays: 4,
    },
  ],
  look,
});

/** Any page may talk to a frame. The real one also checks that `origin` is the panel's. */
const isOurs = (
  event: MessageEvent<unknown>,
): event is MessageEvent<ToPreview> =>
  event.source === window.parent &&
  typeof event.data === "object" &&
  event.data !== null &&
  "from" in event.data &&
  event.data.from === "editor";
const tell = (message: FromPreview) => window.parent.postMessage(message, "*");

/** What still works by itself in a page that is only looked at. */
const works =
  '[data-slot="carousel-indicator"], [data-slot="carousel-next"], [data-slot="carousel-previous"]';
let ours = false;

function Website() {
  const [state, setState] = useState<ToPreview>();
  useEffect(() => {
    const listen = (event: MessageEvent<unknown>) => {
      if (isOurs(event)) setState(event.data);
    };
    const press = (event: MouseEvent) => {
      if (ours || !(event.target instanceof Element)) return;
      const add = event.target.closest<HTMLElement>("[data-insert]");
      const block = event.target.closest<HTMLElement>("[data-block]");
      if (!event.target.closest(works)) {
        event.preventDefault();
        event.stopPropagation();
      }
      if (add)
        tell({
          from: "preview",
          type: "insert",
          index: Number(add.dataset.insert),
        });
      else if (block?.dataset.block)
        tell({ from: "preview", type: "select", id: block.dataset.block });
      else if (event.target.closest("header"))
        tell({ from: "preview", type: "select", id: "look" });
    };
    const type = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      const letter = event.key.toLowerCase();
      const key =
        letter === "s"
          ? "save"
          : letter === "y" || (letter === "z" && event.shiftKey)
            ? "redo"
            : letter === "z"
              ? "undo"
              : undefined;
      if (!key) return;
      event.preventDefault();
      tell({ from: "preview", type: "key", key });
    };
    window.addEventListener("message", listen);
    document.addEventListener("click", press, true);
    document.addEventListener("keydown", type);
    tell({ from: "preview", type: "ready" });
    return () => {
      window.removeEventListener("message", listen);
      document.removeEventListener("click", press, true);
      document.removeEventListener("keydown", type);
    };
  }, []);

  const { go, selected, slide } = state ?? {};
  const gone = useRef(0);
  useLayoutEffect(() => {
    if (!go || gone.current === go || !selected) return;
    const block = document.querySelector(`[data-block="${selected}"]`);
    if (!block) return;
    const first = gone.current === 0;
    gone.current = go;
    const { top, bottom } = block.getBoundingClientRect();
    if (top >= 60 && bottom <= window.innerHeight) return;
    const still =
      first || matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({
      top: window.scrollY + top - 110,
      behavior: still ? "instant" : "smooth",
    });
  }, [go, selected]);
  useEffect(() => {
    if (!selected || slide === undefined) return;
    const dots = document.querySelectorAll<HTMLElement>(
      `[data-block="${selected}"] [data-slot="carousel-indicator"]`,
    );
    if (!dots[slide]) return;
    ours = true;
    dots[slide].click();
    ours = false;
    dots[slide].blur();
  }, [selected, slide]);

  if (!state) return null;
  const { page, over, scale } = state;
  const { logo, ...colors } = page.look;
  const look = {
    ...colors,
    logo: logo ? { id: logo, width: 840, height: 200 } : null,
    banners: [],
  };
  const blocks = page.blocks.filter(({ visible }) => visible);
  const shop = shopWith(look);
  return (
    <ShopContext value={{ shop, site }}>
      <style>{lookStyles(look)}</style>
      <CartProvider initial={null}>
        <div
          className="flex min-h-dvh flex-col"
          style={{ "--k": String(1 / scale) } as React.CSSProperties}
        >
          <Header shop={shop} site={site} />
          <div className="flex flex-1 flex-col">
            <main className="flex flex-col gap-9 pb-10 md:gap-14 md:pb-14">
              {blocks.map((block) => {
                const place = page.blocks.indexOf(block);
                return (
                  <div
                    key={block.id}
                    data-block={block.id}
                    data-chosen={block.id === selected || undefined}
                    data-over={block.id === over || undefined}
                    className="edited"
                  >
                    <BlockView block={block} />
                    <span className="edited-frame">
                      <span className="edited-name">
                        {blockNames[block.type].name}
                      </span>
                    </span>
                    <button
                      type="button"
                      data-insert={place + 1}
                      aria-label={`Thêm khối dưới ${blockNames[block.type].name}`}
                      title="Thêm khối ở đây"
                      className="edited-add"
                    >
                      +
                    </button>
                  </div>
                );
              })}
              {blocks.length === 0 && (
                <button
                  type="button"
                  data-insert={page.blocks.length}
                  className="mx-auto my-24 rounded-md border border-dashed border-input px-10 py-12 text-lg"
                >
                  Trang chủ chưa có khối nào. Bấm để thêm khối đầu tiên.
                </button>
              )}
            </main>
          </div>
          <Footer site={site} />
        </div>
      </CartProvider>
    </ShopContext>
  );
}

const router = createRouter({
  routeTree: createRootRoute({ component: Website }),
  history: createMemoryHistory({ initialEntries: ["/"] }),
  // The other pages aren't here.
  defaultNotFoundComponent: Website,
});
const root = document.getElementById("app");
if (root) createRoot(root).render(<RouterProvider router={router as never} />);
