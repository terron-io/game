import { UserSettings } from "../core/game/UserSettings";
import { getApiBase } from "./Api";
import { getAuthHeader, isLoggedIn } from "./Auth";

/**
 * terron 16.10 (владелец: «запоминай настройки на аккаунте наверное, и именно
 * разница телефоны–десктопы должна храниться»): настройки игры (`settings.*`
 * из localStorage) живут на аккаунте ДВУМЯ записями — телефон и компьютер.
 * Телефон с одного аккаунта получает настройки телефона, ноутбук — свои.
 *
 *  • вход: тянем запись своего типа устройства; есть — применяем (аккаунт
 *    сильнее устройства); нет — выгружаем то, что уже настроено здесь;
 *  • смена настройки: копим и отправляем пачкой через 2 с (ползунок громкости
 *    дёргает запись на каждый шаг — запрос на каждый шаг не нужен);
 *  • гость: ничего не шлём, всё как раньше — только localStorage.
 */
export type SettingsDevice = "desktop" | "mobile";

export function settingsDevice(): SettingsDevice {
  try {
    return globalThis.matchMedia?.("(pointer: coarse)")?.matches === true
      ? "mobile"
      : "desktop";
  } catch {
    return "desktop";
  }
}

const FLUSH_MS = 2000;
let pending: Record<string, string | null> = {};
let timer: ReturnType<typeof setTimeout> | null = null;
let signedIn = false;
let started = false;

async function put(values: Record<string, string | null>): Promise<boolean> {
  try {
    const auth = await getAuthHeader();
    if (!auth) return false;
    const r = await fetch(`${getApiBase()}/me/settings/${settingsDevice()}`, {
      method: "PUT",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ values }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

async function flush() {
  timer = null;
  if (!signedIn || Object.keys(pending).length === 0) return;
  const batch = pending;
  pending = {};
  if (!(await put(batch))) {
    // не дошло — вернём в очередь (новые значения того же ключа сильнее)
    pending = { ...batch, ...pending };
  }
}

function schedule() {
  if (timer !== null) return;
  timer = setTimeout(() => void flush(), FLUSH_MS);
}

/** Тянуть запись аккаунта и применить её (или выгрузить местную). */
export async function pullAccountSettings(): Promise<void> {
  try {
    if (!(await isLoggedIn())) {
      signedIn = false;
      return;
    }
    const auth = await getAuthHeader();
    if (!auth) return;
    const r = await fetch(`${getApiBase()}/me/settings`, {
      headers: { Authorization: auth },
    });
    if (!r.ok) return;
    const body = (await r.json()) as Record<
      SettingsDevice,
      Record<string, string> | null
    >;
    signedIn = true;
    const mine = body[settingsDevice()];
    if (mine === null || mine === undefined) {
      const local = UserSettings.localSettings();
      if (Object.keys(local).length > 0) await put(local);
      return;
    }
    UserSettings.applyRemote(mine);
  } catch {
    /* сеть — останемся на местных настройках */
  }
}

/** Подключить синхронизацию (один раз, из Main). */
export function startSettingsSync(): void {
  if (started) return;
  started = true;
  UserSettings.onPersist = (key, value) => {
    if (!signedIn) return;
    pending[key] = value;
    schedule();
  };
  window.addEventListener("terron-auth-changed", () => {
    void pullAccountSettings();
  });
}

/** Только для тестов: сбросить состояние модуля. */
export function __resetSettingsSyncForTests(): void {
  pending = {};
  if (timer !== null) clearTimeout(timer);
  timer = null;
  signedIn = false;
  started = false;
  UserSettings.onPersist = null;
}
