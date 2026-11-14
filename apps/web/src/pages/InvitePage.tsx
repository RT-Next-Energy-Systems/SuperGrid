// /invite/:token：受邀者登入後開啟連結，按「加入」取得連結指定的角色（AUTH-7）。
// 未登入時 App 會先導向登入頁並帶著 next，登入後回到這裡。
import { useState } from "react";
import { button } from "../components/app/styles";
import { ErrorText, LoadError, Skeleton } from "../components/app/ui";
import { t } from "../i18n";
import { type ApiError, api } from "../lib/api";
import { navigate } from "../lib/router";
import { useApi } from "../lib/use-api";

interface Info {
  role: { name: string } | null;
  inviter: string | null;
  status: "active" | "expired" | "revoked" | "used_up";
  joined: boolean;
}

export function InvitePage({ token }: { token: string }) {
  const { state } = useApi<Info>(`/invites/${encodeURIComponent(token)}`);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const shell = (children: React.ReactNode) => <main className="mx-auto flex w-full max-w-sm flex-col gap-4 px-4 py-16">{children}</main>;

  if (state.status === "loading") return shell(<Skeleton rows={3} />);
  if (state.status === "error") {
    return shell(state.httpStatus === 404 ? <p role="alert" className="text-sm text-danger">{t("invite.invalid")}</p> : <LoadError error={state.error} httpStatus={state.httpStatus} />);
  }
  const info = state.data;

  if (info.joined) {
    return shell(
      <>
        <p className="text-sm">{t("invite.alreadyJoined")}</p>
        <div>
          <button type="button" className={button.primary} onClick={() => navigate("/")}>
            {t("invite.open")}
          </button>
        </div>
      </>,
    );
  }
  if (info.status !== "active") return shell(<p role="alert" className="text-sm text-danger">{t(`invite.status.${info.status}`)}</p>);

  return shell(
    <>
      <h1 className="text-xl font-medium">{info.inviter ? t("invite.from", { name: info.inviter }) : t("app.name")}</h1>
      {info.role && <p className="text-sm text-muted-foreground">{info.role.name}</p>}
      <div>
        <button
          type="button"
          className={button.primary}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const res = await api("POST", `/invites/${encodeURIComponent(token)}/accept`);
            setBusy(false);
            if (!res.ok) return setError(res.error);
            // 角色變了，權限要重新取得：整頁重新載入。
            window.location.assign("/");
          }}
        >
          {t("invite.join")}
        </button>
      </div>
      <ErrorText error={error} />
    </>,
  );
}
