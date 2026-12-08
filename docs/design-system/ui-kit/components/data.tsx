"use client";
import { Fragment, forwardRef, useMemo, useState, type ForwardedRef, type HTMLAttributes, type ReactElement, type ReactNode } from "react";
import { join } from "./platform";
import { ChevronRightSvg } from "./context";

export interface DataTableColumn<T> {
  key: string;
  header: ReactNode;
  sortable?: boolean;
  align?: "left" | "center" | "right";
  width?: string;
  render: (row: T, index: number) => ReactNode;
}

export interface DataTableProps<T> extends Omit<HTMLAttributes<HTMLDivElement>, "onSelect"> {
  columns: DataTableColumn<T>[];
  rows: T[];
  getRowKey: (row: T, index: number) => string;
  sortKey?: string;
  sortDir?: "asc" | "desc";
  onSortChange?: (key: string, dir: "asc" | "desc") => void;
  selectable?: boolean;
  selectedKeys?: string[];
  onSelectedKeysChange?: (keys: string[]) => void;
  /** 可展開列內容；提供時自動於最左側加入展開控制欄 */
  renderExpanded?: (row: T, index: number) => ReactNode;
  expandedKeys?: string[];
  defaultExpandedKeys?: string[];
  onExpandedKeysChange?: (keys: string[]) => void;
  /** 展開列的無障礙名稱（預設「展開／收合列 N」） */
  expandRowLabel?: (index: number, expanded: boolean) => string;
  /** 儲存格回傳 null／undefined／空字串時的預設顯示（依 patterns.md §6 預設「—」） */
  emptyValue?: ReactNode;
  stickyHeader?: boolean;
  loading?: boolean;
  loadingSlot?: ReactNode;
  emptySlot?: ReactNode;
  onRowClick?: (row: T) => void;
  selectAllLabel?: string;
  /** 單列勾選的無障礙名稱，傳入列序號（預設「選取列 N」） */
  selectRowLabel?: (index: number) => string;
}

/** 資料表 DataTable：支援欄位排序（th[aria-sort]）、列選取、可展開列、空值預設「—」、sticky 表頭、載入與空狀態插槽。 */
function DataTableInner<T>(
  {
    columns,
    rows,
    getRowKey,
    sortKey,
    sortDir = "asc",
    onSortChange,
    selectable = false,
    selectedKeys = [],
    onSelectedKeysChange,
    renderExpanded,
    expandedKeys,
    defaultExpandedKeys = [],
    onExpandedKeysChange,
    expandRowLabel = (n, exp) => (exp ? `收合列 ${n}` : `展開列 ${n}`),
    emptyValue = "—",
    stickyHeader = false,
    loading = false,
    loadingSlot,
    emptySlot,
    onRowClick,
    selectAllLabel = "全選列",
    selectRowLabel = (n) => `選取列 ${n}`,
    className,
    ...rest
  }: DataTableProps<T>,
  ref: ForwardedRef<HTMLDivElement>,
) {
  const [internalExpanded, setInternalExpanded] = useState<string[]>(defaultExpandedKeys);
  const activeExpanded = expandedKeys ?? internalExpanded;
  const expandable = Boolean(renderExpanded);

  const rowKeys = useMemo(() => rows.map((r, i) => getRowKey(r, i)), [rows, getRowKey]);
  const allSelected = rowKeys.length > 0 && rowKeys.every((k) => selectedKeys.includes(k));
  const someSelected = rowKeys.some((k) => selectedKeys.includes(k)) && !allSelected;

  const toggleAll = () => {
    if (!onSelectedKeysChange) return;
    if (allSelected) onSelectedKeysChange([]);
    else onSelectedKeysChange(rowKeys);
  };

  const toggleRow = (key: string) => {
    if (!onSelectedKeysChange) return;
    if (selectedKeys.includes(key)) onSelectedKeysChange(selectedKeys.filter((k) => k !== key));
    else onSelectedKeysChange([...selectedKeys, key]);
  };

  const toggleExpand = (key: string) => {
    const next = activeExpanded.includes(key)
      ? activeExpanded.filter((k) => k !== key)
      : [...activeExpanded, key];
    if (expandedKeys === undefined) setInternalExpanded(next);
    onExpandedKeysChange?.(next);
  };

  const handleSort = (colKey: string) => {
    if (!onSortChange) return;
    const nextDir: "asc" | "desc" = sortKey === colKey && sortDir === "asc" ? "desc" : "asc";
    onSortChange(colKey, nextDir);
  };

  if (loading && loadingSlot) {
    return (
      <div ref={ref} className={join("ui-table-wrap", className)} {...rest}>
        {loadingSlot}
      </div>
    );
  }

  if (!loading && rows.length === 0 && emptySlot) {
    return (
      <div ref={ref} className={join("ui-table-wrap", className)} {...rest}>
        {emptySlot}
      </div>
    );
  }

  const totalColSpan = columns.length + (selectable ? 1 : 0) + (expandable ? 1 : 0);

  return (
    <div ref={ref} className={join("ui-table-wrap", stickyHeader && "ui-table--sticky", className)} {...rest}>
      <table className="ui-table">
        <thead>
          <tr>
            {expandable && <th className="ui-table-expand-col" aria-label="展開控制" />}
            {selectable && (
              <th style={{ width: "2.5rem" }}>
                <input
                  type="checkbox"
                  aria-label={selectAllLabel}
                  checked={allSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someSelected;
                  }}
                  className="ui-checkbox ui-hit-ext"
                  onChange={toggleAll}
                />
              </th>
            )}
            {columns.map((col) => {
              const isSorted = sortKey === col.key;
              const ariaSort = col.sortable ? (isSorted ? (sortDir === "asc" ? "ascending" : "descending") : "none") : undefined;
              const alignClass = col.align === "right" ? "ui-table-cell--right" : col.align === "center" ? "ui-table-cell--center" : undefined;
              return (
                <th key={col.key} aria-sort={ariaSort} className={alignClass} style={{ width: col.width }}>
                  {col.sortable ? (
                    <button type="button" className="ui-table-sort ui-hit-ext" onClick={() => handleSort(col.key)}>
                      <span>{col.header}</span>
                      <span aria-hidden="true">{isSorted ? (sortDir === "asc" ? "↑" : "↓") : "↕"}</span>
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => {
            const key = getRowKey(row, idx);
            const selected = selectable && selectedKeys.includes(key);
            const expanded = expandable && activeExpanded.includes(key);
            return (
              <Fragment key={key}>
                <tr
                  className={selected ? "ui-table-row--selected" : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  {expandable && (
                    <td className="ui-table-expand-col" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="ui-table-expand-btn ui-hit-ext"
                        aria-expanded={expanded}
                        aria-label={expandRowLabel(idx + 1, expanded)}
                        onClick={() => toggleExpand(key)}
                      >
                        <ChevronRightSvg />
                      </button>
                    </td>
                  )}
                  {selectable && (
                    <td onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={selectRowLabel(idx + 1)}
                        checked={selected}
                        className="ui-checkbox ui-hit-ext"
                        onChange={() => toggleRow(key)}
                      />
                    </td>
                  )}
                  {columns.map((col) => {
                    const alignClass = col.align === "right" ? "ui-table-cell--right" : col.align === "center" ? "ui-table-cell--center" : undefined;
                    const rendered = col.render(row, idx);
                    const cellContent =
                      emptyValue !== null && (rendered === null || rendered === undefined || rendered === "")
                        ? emptyValue
                        : rendered;
                    return (
                      <td key={col.key} className={alignClass}>
                        {cellContent}
                      </td>
                    );
                  })}
                </tr>
                {expanded && renderExpanded && (
                  <tr className="ui-table-expanded-row">
                    <td colSpan={totalColSpan}>{renderExpanded(row, idx)}</td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export const DataTable = forwardRef(DataTableInner) as <T>(
  props: DataTableProps<T> & { ref?: ForwardedRef<HTMLDivElement> },
) => ReactElement;
