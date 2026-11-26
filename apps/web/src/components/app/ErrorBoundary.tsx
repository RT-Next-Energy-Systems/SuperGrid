// 頁面層級的錯誤邊界（參考 shadcn-admin 的 GeneralError／errorComponent，ADR 0044）：
// 某個頁面在渲染時丟出例外（或延遲載入的區塊載不下來）時，只換掉這個頁面，側邊欄與導覽仍可用，並給「重試」與「回首頁」。
import { Component, type ReactNode } from "react";
import { t } from "../../i18n";
import { button } from "./styles";
import { Link } from "./ui";

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("page crashed", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert" className="mx-auto flex w-full max-w-page flex-col items-start gap-4 px-4 py-6">
        <p className="text-sm text-muted-foreground">{t("error.pageCrashed")}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button.primary} onClick={() => this.setState({ failed: false })}>
            {t("state.retry")}
          </button>
          <Link href="/" className={button.secondary}>
            {t("nav.backHome")}
          </Link>
        </div>
      </main>
    );
  }
}
