// 資料庫畫面共用的狀態與操作，由 DatabaseView 提供，儲存格與選單透過 context 取用。
import { createContext, useContext } from "react";
import type { ApiError } from "../../../lib/api";
import type { DbMeta, Option, Property, Refs, Row } from "./types";

export interface PersonInfo { id: string; name: string; avatarUrl: string | null }

export interface DbContextValue {
  meta: DbMeta;
  canEdit: boolean;
  refs: Refs;
  people: PersonInfo[];
  /** 寫入一列的屬性值（樂觀更新後送出，失敗時還原並顯示錯誤）。 */
  setCells(rowId: string, cells: Record<string, unknown>, record?: boolean): Promise<boolean>;
  setTitle(rowId: string, title: string): Promise<boolean>;
  /** 在選項型屬性中新增選項，回傳新選項。 */
  createOption(prop: Property, name: string): Promise<Option | null>;
  openRow(rowId: string): void;
  /** 取得另一個資料庫的列（關聯選擇用）。 */
  searchRows(databaseId: string, query: string): Promise<{ id: string; title: string }[]>;
  reportError(error: ApiError): void;
  /** 重新載入列（檔案上傳這類由伺服器直接寫入的變更之後）。 */
  refresh(): Promise<void>;
  /** 執行按鈕屬性的動作。 */
  runButton(rowId: string, propertyId: string): Promise<boolean>;
  rowsById: Map<string, Row>;
}

export const DbContext = createContext<DbContextValue | null>(null);

export function useDb(): DbContextValue {
  const v = useContext(DbContext);
  if (!v) throw new Error("DbContext missing");
  return v;
}
