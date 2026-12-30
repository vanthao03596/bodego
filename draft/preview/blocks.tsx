import { Link, linkOptions } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { Banners, panel } from "../../storefront/src/components/banners";
import { ButtonLink } from "../../storefront/src/components/button";
import { Photo } from "../../storefront/src/components/photo";
import {
  CardSkeleton,
  ProductCard,
  cardGrid,
} from "../../storefront/src/components/product-card";
import { Promises } from "../../storefront/src/components/promises";
import { m } from "../../storefront/src/paraglide/messages";
import type { Block, Settings, Target } from "../page";
import { categories, collections, productsOf } from "../sample";
import { useMoney, useShop } from "./use-shop";

/** The blocks as customers see them, with the website's own parts. */
export function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "banner":
      return <BannerBlock {...block.settings} />;
    case "collection":
      return <CollectionBlock {...block.settings} />;
    case "categories":
      return <CategoriesBlock {...block.settings} />;
    case "products":
      return <ProductsBlock {...block.settings} />;
    case "promises":
      return <Promises shop={useShopOf()} />;
    case "picture":
      return <PictureBlock {...block.settings} />;
    case "text":
      return <TextBlock {...block.settings} />;
  }
}
const useShopOf = () => useShop().shop;

const EMPTY = "trong.webp";
/** For a block that customers wouldn't see: staff have to see where it is. */
const Nothing = ({ children }: { children: string }) => (
  <div className="shell">
    <p className="rounded-md border border-dashed border-input px-6 py-12 text-center text-muted-foreground">
      {children}
    </p>
  </div>
);

function BannerBlock({ slides }: Settings["banner"]) {
  if (slides.length === 0) return <Nothing>Chưa có banner nào.</Nothing>;
  return (
    <Banners
      key={slides.length}
      banners={slides.map(({ target, imageId, ...slide }) => ({
        ...slide,
        imageId: imageId ?? EMPTY,
        title: slide.title || "Tiêu đề banner",
        link: target.kind,
        slug: target.slug,
      }))}
    />
  );
}

function CollectionBlock({ slug }: Settings["collection"]) {
  const { formatMoney } = useMoney();
  const place = collections.find((one) => one.slug === slug);
  if (!place) return <Nothing>Chưa chọn bộ sưu tập.</Nothing>;
  const items = productsOf({ source: "collection", slug });
  const from = Math.min(...items.map(({ price }) => price));
  return (
    <section
      className={`${panel} flex flex-col overflow-hidden rounded-lg bg-hero [--photo:clamp(16rem,32vw,33.5rem)] md:min-h-[calc(var(--photo)*5/4)] md:flex-row-reverse`}
    >
      <div className="flex shrink-0">
        {items.slice(0, 2).map((product, index) => (
          <div
            key={product.id}
            className={`aspect-5/6 w-full md:aspect-auto md:w-(--photo) ${index > 0 ? "max-md:hidden" : ""}`}
          >
            <Photo id={product.imageId} alt="" first />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4 p-5 max-md:on-brand md:min-w-0 md:flex-1 md:flex-col md:flex-nowrap md:items-start md:justify-end md:gap-5 md:p-[clamp(1.5rem,3.4vw,3rem)]">
        <div className="min-w-0 flex-1 basis-40 md:flex-none md:basis-auto">
          <h2 className="heading text-[2.5rem] leading-[1.05] md:text-[clamp(2.25rem,5vw,4.25rem)]">
            {place.title}
          </h2>
          <p className="mt-2 text-[0.9375rem] md:mt-4 md:text-lg">
            {m.home_range({
              products: m.products({ count: items.length }),
              from: formatMoney(from),
            })}
          </p>
        </div>
        <ButtonLink
          to="/bo-suu-tap/$handle"
          params={{ handle: slug }}
          className="max-md:bg-background max-md:text-ink"
        >
          {m.home_see_collection({ title: place.title })}
        </ButtonLink>
      </div>
    </section>
  );
}

function CategoriesBlock({ all, slugs }: Settings["categories"]) {
  const shown = all
    ? categories
    : categories.filter(({ slug }) => slugs.includes(slug));
  if (shown.length === 0) return <Nothing>Chưa chọn danh mục nào.</Nothing>;
  return (
    <nav aria-label={m.home_categories()} className="shell">
      <ul className="grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-4 md:gap-x-4">
        {shown.map((place) => (
          <li key={place.slug}>
            <Link
              to="/danh-muc/$slug"
              params={{ slug: place.slug }}
              className="group flex flex-col gap-2.5 rounded-md"
            >
              <span className="block aspect-square overflow-hidden rounded-md bg-tile *:object-top">
                <Photo id={place.imageId} alt="" />
              </span>
              <span className="heading text-xl group-hover:underline md:text-[1.375rem]">
                {place.title}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const seeAll = ({ source, slug }: Settings["products"]) =>
  source === "collection"
    ? linkOptions({ to: "/bo-suu-tap/$handle", params: { handle: slug } })
    : source === "newest"
      ? linkOptions({ to: "/san-pham", search: { sap: "moi" } })
      : linkOptions({ to: "/san-pham" });

/** Other products are the only thing that the frame has to ask the server for. Here it only waits. */
function useProducts({ source, slug }: Settings["products"]) {
  const key = `${source} ${slug}`;
  const [ready, setReady] = useState(key);
  useEffect(() => {
    const timer = setTimeout(() => setReady(key), 350);
    return () => clearTimeout(timer);
  }, [key]);
  return ready === key ? productsOf({ source, slug }) : undefined;
}

function ProductsBlock(settings: Settings["products"]) {
  const { title, look } = settings;
  const products = useProducts(settings);
  const band = look === "band";
  const count = band ? 3 : settings.count;
  if (products?.length === 0) {
    return (
      <Nothing>
        Chưa chọn bộ sưu tập, hoặc bộ sưu tập này chưa có sản phẩm.
      </Nothing>
    );
  }
  const cards = products
    ? products
        .slice(0, count)
        .map((one) => <ProductCard key={one.id} product={one} />)
    : Array.from({ length: count }, (_, index) => <CardSkeleton key={index} />);
  if (band) {
    return (
      <section
        className={`${panel} overflow-hidden rounded-lg on-brand bg-(image:--band-image) bg-cover bg-center p-4 md:flex md:items-center md:gap-10 md:p-12`}
      >
        <div className="mb-4 flex items-center justify-between gap-4 md:mb-0 md:flex-1 md:flex-col md:items-start md:gap-5">
          <h2 className="heading text-[1.75rem] md:text-[clamp(2rem,3.8vw,3.25rem)]">
            {title}
          </h2>
          <ButtonLink look="light" {...seeAll(settings)}>
            {m.home_see_all()}
          </ButtonLink>
        </div>
        <ul className="strip snap-x gap-3 md:mx-0 md:grid md:flex-[2.2] md:grid-cols-3 md:gap-4 md:overflow-visible md:px-0">
          {cards.map((card) => (
            <li key={card.key} className="w-40 shrink-0 snap-start md:w-auto">
              {card}
            </li>
          ))}
        </ul>
      </section>
    );
  }
  return (
    <section className="shell">
      <div className="mb-3 flex items-baseline justify-between gap-3 md:mb-5">
        <h2 className="heading text-[1.75rem] md:text-[2.125rem]">{title}</h2>
        <Link
          {...seeAll(settings)}
          className="flex min-h-11 items-center text-[0.9375rem] font-medium whitespace-nowrap underline underline-offset-4"
        >
          {m.home_see_all()}
        </Link>
      </div>
      <ul className={cardGrid}>
        {cards.map((card) => (
          <li key={card.key}>{card}</li>
        ))}
      </ul>
    </section>
  );
}

const leadsTo = ({ kind, slug }: Target) => {
  if (kind === "category")
    return linkOptions({ to: "/danh-muc/$slug", params: { slug } });
  if (kind === "collection")
    return linkOptions({ to: "/bo-suu-tap/$handle", params: { handle: slug } });
  if (kind === "product")
    return linkOptions({ to: "/san-pham/$handle", params: { handle: slug } });
  return linkOptions({ to: "/san-pham" });
};

function PictureBlock({
  imageId,
  side,
  title,
  body,
  button,
  target,
}: Settings["picture"]) {
  return (
    <section className="shell grid items-center gap-5 md:grid-cols-2 md:gap-[clamp(2rem,6vw,6rem)]">
      <div
        className={`aspect-4/3 overflow-hidden rounded-lg bg-tile ${side === "right" ? "md:order-last" : ""}`}
      >
        <Photo id={imageId ?? EMPTY} alt="" />
      </div>
      <div className="flex flex-col items-start gap-3 md:gap-5">
        {title && (
          <h2 className="heading text-[1.75rem] md:text-[clamp(2rem,3.4vw,3rem)]">
            {title}
          </h2>
        )}
        {body && (
          <p className="max-w-[34rem] whitespace-pre-line md:text-lg">{body}</p>
        )}
        {target.kind !== "none" && (
          <ButtonLink look="outline" {...leadsTo(target)} className="mt-1">
            {button || m.home_banner_button()}
          </ButtonLink>
        )}
      </div>
    </section>
  );
}

function TextBlock({ title, body, button, target }: Settings["text"]) {
  return (
    <section className="shell flex flex-col items-center gap-3 py-2 text-center md:gap-4 md:py-4">
      {title && (
        <h2 className="heading text-[1.75rem] md:text-[2.5rem]">{title}</h2>
      )}
      {body && (
        <p className="max-w-[40rem] whitespace-pre-line md:text-lg">{body}</p>
      )}
      {target.kind !== "none" && (
        <ButtonLink {...leadsTo(target)} className="mt-2">
          {button || m.home_banner_button()}
        </ButtonLink>
      )}
    </section>
  );
}
