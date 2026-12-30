import { createContext, use } from "react";

import { moneyOf } from "../../storefront/src/lib/money";
import type { Shop } from "../../storefront/src/lib/shop";
import type { Site } from "../../storefront/src/server/env.server";

/** Instead of the root route's data: it changes while staff are editing. */
export const ShopContext = createContext<
  { shop: Shop; site: Site } | undefined
>(undefined);

export function useShop() {
  const about = use(ShopContext);
  if (!about) throw new Error("useShop needs a ShopContext");
  return about;
}
export const useMoney = () => moneyOf(useShop().shop);
