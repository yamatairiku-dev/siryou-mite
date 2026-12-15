import {
  createCookieSessionStorage,
  redirect,
  redirectDocument,
} from "react-router";
import { parseEasyAuthPrincipal } from "~/lib/auth/easy-auth.server";
import { hasAppAccessRole } from "~/lib/auth/roles.server";
import { env } from "~/lib/env.server";

export type AppUser = {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  roles: string[];
  groups: string[];
};

type SessionData = {
  user: AppUser;
};

type FlashData = {
  error: string;
};

export async function getUser(request: Request): Promise<AppUser | null> {
  if (env.AUTH_MODE === "easyauth") {
    const principal = request.headers.get("X-MS-CLIENT-PRINCIPAL");
    // 構成値が無い場合は`parseEasyAuthPrincipal`が例外を投げる(空文字のtenantと
    // 一致してしまう経路を作らない)。`env`側でも`AUTH_MODE=easyauth`のときは
    // `ENTRA_TENANT_ID`必須としている(設計 §4.1, §7.1.1)。
    return principal
      ? parseEasyAuthPrincipal(principal, env.ENTRA_TENANT_ID)
      : null;
  }

  const session = await getDevSessionStorage().getSession(
    request.headers.get("Cookie"),
  );
  return session.get("user") ?? null;
}

export async function requireUser(request: Request): Promise<AppUser> {
  const user = await getUser(request);
  if (!user) {
    const target = new URL(request.url);
    const returnTo = `${target.pathname}${target.search}`;
    throw redirect(`/auth/login?returnTo=${encodeURIComponent(returnTo)}`);
  }
  // App Roleが無い場合はfail closedで拒否する(設計 §4.1, §7.1)。`Admin`は`User`との
  // 二重割り当て無しで一般機能を使える。所属(`groups`)は任意の属性で、取得できた
  // 場合だけ監査履歴へ記録し、無くても利用を拒否しない。
  if (!hasAppAccessRole(user)) {
    throw new Response("このアプリを利用する権限がありません", { status: 403 });
  }
  return user;
}

export async function createUserSession(
  user: AppUser,
  redirectTo = "/app",
): Promise<Response> {
  if (env.AUTH_MODE !== "dev") {
    throw new Error("アプリ内セッションはローカル開発専用です");
  }
  const sessionStorage = getDevSessionStorage();
  const session = await sessionStorage.getSession();
  session.set("user", user);

  return redirect(safeInternalPath(redirectTo), {
    headers: {
      "Set-Cookie": await sessionStorage.commitSession(session),
    },
  });
}

export async function destroyUserSession(request: Request): Promise<Response> {
  if (env.AUTH_MODE === "easyauth") {
    // `/.auth/logout`はEasy Authのendpointで、アプリのrouteではない。画面内の遷移
    // (client side navigation)として扱うと404になるため、document全体の遷移にする。
    const postLogoutUri = new URL("/", env.APP_ORIGIN).toString();
    return redirectDocument(
      `/.auth/logout?post_logout_redirect_uri=${encodeURIComponent(postLogoutUri)}`,
    );
  }

  const sessionStorage = getDevSessionStorage();
  const session = await sessionStorage.getSession(
    request.headers.get("Cookie"),
  );
  return redirect("/", {
    headers: {
      "Set-Cookie": await sessionStorage.destroySession(session),
    },
  });
}

function getDevSessionStorage() {
  if (env.AUTH_MODE !== "dev" || !env.SESSION_SECRET) {
    throw new Error("開発用セッション設定がありません");
  }

  return createCookieSessionStorage<SessionData, FlashData>({
    cookie: {
      name: "company_session",
      httpOnly: true,
      maxAge: env.SESSION_MAX_AGE_SECONDS,
      path: "/",
      sameSite: "lax",
      secrets: [env.SESSION_SECRET],
      secure: false,
    },
  });
}

/**
 * ログイン後の戻り先として、アプリ内のpathだけを受け付ける(open redirect対策)。
 *
 * ブラウザは`\`を`/`として扱い、tab・改行を取り除いてからURLを解釈するため、
 * `/\evil.example`や`/\t/evil.example`は外部サイトへの移動になる。先頭の文字だけで
 * 判定せず、これらの文字を含む値は拒否したうえで、標準のURLパーサーで同じ
 * オリジンに収まることを確かめる。
 */
export function safeInternalPath(value: string | null | undefined): string {
  const fallback = "/app";
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return fallback;
  }
  // `\`と制御文字(tab・改行を含む)を含む戻り先は、正規化の差で外部へ出られるため拒否する。
  if (/[\\\u0000-\u001f\u007f]/.test(value)) {
    return fallback;
  }

  const base = "http://internal.invalid";
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return fallback;
  }
  if (url.origin !== base) {
    return fallback;
  }
  // `/.//evil.example`や`/..//evil.example`は、URLとして整えると`//evil.example`になる。
  // `//`で始まる値はブラウザが別のホストへの移動として扱うため、整えた後にも確かめる。
  const path = `${url.pathname}${url.search}${url.hash}`;
  return path.startsWith("//") ? fallback : path;
}
