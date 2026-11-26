// 分頁（ux-guidelines：超過 20 筆要分頁或虛擬捲動；頁碼放在網址，重新整理與分享連結都會保留，ADR 0044）。
// 用法：const pg = usePage(items.length); items.slice(pg.from, pg.to) …；<Pager {...pg} total={items.length} />
import { t } from "../../i18n";
import { navigate, useSearch } from "../../lib/router";
import { Pagination, PaginationContent, PaginationItem, PaginationNext, PaginationPrevious } from "@/components/ui/pagination";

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

/** 只有超過一頁才出現。shadcn/ui 的 Pagination：上一頁、下一頁是真的連結（href 帶 ?page=），點擊在前端換頁、不重新載入。 */
export function Pager({ page, pages, setPage, total, from, to, param }: ReturnType<typeof usePage> & { total: number }) {
  if (pages <= 1) return null;
  const hrefFor = (n: number) => {
    const next = new URLSearchParams(window.location.search);
    if (n <= 1) next.delete(param);
    else next.set(param, String(n));
    return `${window.location.pathname}${next.toString() ? `?${next}` : ""}`;
  };
  const go = (n: number) => (e: React.MouseEvent) => {
    e.preventDefault();
    setPage(n);
  };
  const off = "pointer-events-none opacity-50";
  return (
    <Pagination aria-label={t("pager.label")} className="items-center justify-between gap-2 py-2 text-sm text-muted-foreground">
      <span className="tabular-nums">{t("pager.range", { from: from + 1, to: Math.min(to, total), total })}</span>
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious href={hrefFor(page - 1)} aria-label={t("pager.prev")} aria-disabled={page <= 1} className={page <= 1 ? off : ""} onClick={go(page - 1)} />
        </PaginationItem>
        <PaginationItem>
          <span className="min-w-12 text-center tabular-nums" aria-current="page">
            {page} / {pages}
          </span>
        </PaginationItem>
        <PaginationItem>
          <PaginationNext href={hrefFor(page + 1)} aria-label={t("pager.next")} aria-disabled={page >= pages} className={page >= pages ? off : ""} onClick={go(page + 1)} />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}
