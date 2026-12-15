// 個人便利貼（#99、NOTE-1）：獨立頁面，不在任何專案底下；只有自己看得到。
import { PageBar, PageTitle } from "../../components/app/PageBar";
import { t } from "../../i18n";
import { NotesPanel } from "./NotesPanel";

export function NotesPage() {
  return (
    <main className="mx-auto flex w-full max-w-page flex-col gap-3 px-4 pb-6">
      <NotesPanel
        scope={{ kind: "personal" }}
        header={(controls) => (
          <PageBar>
            <PageTitle>{t("nav.notes")}</PageTitle>
            {controls}
          </PageBar>
        )}
      />
    </main>
  );
}
