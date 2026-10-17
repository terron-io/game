// terron 07.10: вход через Google — где он есть и как его показать.
//
// Где: только на НАШЕМ сайте и в нашей Android-апке.
//   • площадки (ВК, ОК, Пикабу, Яндекс…) — нет: там свой автовход, а чужая
//     авторизация в кадре — повод для отказа модерации (и Google сам блокирует
//     вход во встроенных браузерах);
//   • iOS-апка — нет: правило App Store 4.8 требует рядом «Войти через Apple»;
//   • Android-апка — да, но НАТИВНО (Credential Manager): веб-кнопка Google в
//     WebView не работает (disallowed_useragent).
// Сервер в обоих случаях получает ID-токен, выписанный на один и тот же
// веб-клиент, — проверка одна (platform-api/src/auth/googleSignIn.ts).
import { isAndroidNativeHost, payHost } from "./PayGate";
import { Host } from "./PlatformHost";

/** Веб-клиент Google проекта terron-io (публичный, тот же у сервера). */
export const GOOGLE_WEB_CLIENT_ID =
  "360843186102-cm1q0g1rgas4oru15q823sorfj9ob9df.apps.googleusercontent.com";

export type GoogleSignInMode = "web" | "android" | null;

export function googleSignInMode(): GoogleSignInMode {
  if (Host.isPlatform()) return null;
  const h = payHost();
  if (h.kind === "site") return "web";
  if (isAndroidNativeHost(h)) return "android";
  return null;
}

interface GsiApi {
  accounts: {
    id: {
      initialize(o: {
        client_id: string;
        callback: (r: { credential?: string }) => void;
        ux_mode?: "popup" | "redirect";
        auto_select?: boolean;
        use_fedcm_for_button?: boolean;
      }): void;
      renderButton(el: HTMLElement, o: Record<string, unknown>): void;
    };
  };
}

let gsiPromise: Promise<GsiApi | null> | null = null;

/** Скрипт Google грузим только когда экран входа реально открыт. */
function loadGsi(): Promise<GsiApi | null> {
  const w = window as unknown as { google?: GsiApi };
  if (w.google?.accounts?.id) return Promise.resolve(w.google);
  gsiPromise ??= new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve(w.google?.accounts?.id ? w.google : null);
    s.onerror = () => {
      gsiPromise = null; // сеть вернётся — попробуем снова
      resolve(null);
    };
    document.head.appendChild(s);
  });
  return gsiPromise;
}

let onCredential: ((credential: string) => void) | null = null;
let initialized = false;

/**
 * Нарисовать кнопку Google в `el`. Колбэк один на страницу (GSI
 * инициализируется один раз), поэтому последний смонтированный экран и
 * получает токен.
 */
export async function mountGoogleButton(
  el: HTMLElement,
  cb: (credential: string) => void,
  lang: string,
): Promise<boolean> {
  onCredential = cb;
  const g = await loadGsi();
  if (!g || !el.isConnected) return false;
  if (!initialized) {
    g.accounts.id.initialize({
      client_id: GOOGLE_WEB_CLIENT_ID,
      callback: (r) => {
        if (r.credential) onCredential?.(r.credential);
      },
      ux_mode: "popup",
      auto_select: false,
      use_fedcm_for_button: true,
    });
    initialized = true;
  }
  el.replaceChildren();
  g.accounts.id.renderButton(el, {
    type: "standard",
    theme: "outline",
    size: "large",
    shape: "rectangular",
    text: "continue_with",
    logo_alignment: "center",
    width: Math.max(200, Math.min(400, el.clientWidth || 260)),
    locale: lang,
  });
  return true;
}

/** Android-апка: токен из Credential Manager (null — отказ или отмена). */
export async function androidGoogleIdToken(): Promise<string | null> {
  const m = await import("./AndroidApp");
  return m.googleIdToken(GOOGLE_WEB_CLIENT_ID);
}
