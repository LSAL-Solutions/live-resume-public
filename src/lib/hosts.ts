// Which site a request is for. myliveresi.com is the product's own site (the Live Résumé landing, pages/live-resume.astro);
// every other host, lcoleman.myliveresi.com and localhost included, is Leo's portfolio.
const PRODUCT_HOSTS = new Set(["myliveresi.com", "www.myliveresi.com"]);

export function isProductHost(host: string | null): boolean {
  if (!host) return false;
  const name = host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  return PRODUCT_HOSTS.has(name);
}
