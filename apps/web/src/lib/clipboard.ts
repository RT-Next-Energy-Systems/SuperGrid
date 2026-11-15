// 複製文字（design.md 7.2）：全站唯一的複製入口。失敗（權限被拒、非安全環境）時用錯誤提示顯示內容讓使用者手動複製，不用 window.prompt。
import { t } from "../i18n";
import { showToast } from "./toast";

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    showToast({ tone: "error", message: t("copy.failed", { text }) });
    return false;
  }
}
