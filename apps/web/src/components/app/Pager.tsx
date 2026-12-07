// 分頁（ux-guidelines：超過 20 筆要分頁或虛擬捲動；頁碼放在網址，重新整理與分享連結都會保留，ADR 0044）。
// 用法：const pg = usePage(items.length); items.slice(pg.from, pg.to) …；<Pager {...pg} total={items.length} />
import { Pager as KitPager } from "@kit/UI";
import { t } from "../../i18n";
import { navigate, useSearch } from "../../lib/router";

export const PAGE_SIZE = 20;

export function usePage(total: number, size = PAGE_SIZE, param = "page") {
  const search = useSearch();
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(Math.max(1, Math.floor(Number(search.get(param))) || 1), pages);
  function setPage(n: number) {
    const next = new URLSearchParams(window.location.search);
    if (n <= 1) next.delete(param);
    else next.set(param, String(n));
    navigate(`${window.location.pathname}${next.toString() ? `?${next}` : ""}`, { replace: true });
  }
  return { page, pages, setPage, size, param, from: (page - 1) * size, to: page * size };
}

/** 只有超過一頁才出現。RTnexen UI Kit 的 Pager（連結版）：上一頁、下一頁是真的連結（href 帶 ?page=），點擊在前端換頁、不重新載入。 */
export function Pager({ page, pages, setPage, total, size, param }: ReturnType<typeof usePage> & { total: number }) {
  const hrefFor = (n: number) => {
    const next = new URLSearchParams(window.location.search);
    if (n <= 1) next.delete(param);
    else next.set(param, String(n));
    return `${window.location.pathname}${next.toString() ? `?${next}` : ""}`;
  };
  return (
    <KitPager
      aria-label={t("pager.label")}
      page={page}
      totalPages={pages}
      total={total}
      pageSize={size}
      hideWhenSingle
      getHref={hrefFor}
      onNavigate={(n, e) => {
        e.preventDefault();
        setPage(n);
      }}
      onChange={setPage}
      labels={{
        prev: t("pager.prev"),
        next: t("pager.next"),
        page: (p, all) => `${p} / ${all}`,
        range: (from, to, all) => t("pager.range", { from, to, total: all }),
      }}
    />
  );
}
