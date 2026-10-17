// terron 06.10: состояние ДЕМО СКИНА (см. SkinDemo.ts) — отдельным модулем БЕЗ
// импортов, чтобы его могли читать аналитика, рендер, LocalServer и навигация,
// не затягивая лобби-код и не ловя циклические импорты.

let active = false;

/** Текущая игра — демо скина (ничего не засчитывается). */
export function isSkinDemoActive(): boolean {
  return active;
}

export function setSkinDemoActive(v: boolean): void {
  active = v;
}

// Метка «после выхода из демо вернуть в /skins». sessionStorage, а не память:
// большинство выходов из матча — полная перезагрузка на «/».
const RETURN_KEY = "terron_skin_demo_return";

export function markSkinDemoReturn(): void {
  try {
    sessionStorage.setItem(RETURN_KEY, "1");
  } catch {
    /* без sessionStorage просто вернёмся на главную */
  }
}

/** Забрать метку возврата (одноразово). true — надо открыть редактор скинов. */
export function consumeSkinDemoReturn(): boolean {
  try {
    if (sessionStorage.getItem(RETURN_KEY) !== "1") return false;
    sessionStorage.removeItem(RETURN_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Адрес идущего демо. F5 по нему возвращает в редактор (см. Main.handleUrl). */
export const SKIN_DEMO_PATH = "/skin-demo";

export const SKIN_DEMO_BANNER_ID = "terron-skin-demo-banner";

/** Демо закончилось (ушли из матча): снять флаг и плашку. */
export function endSkinDemo(): void {
  active = false;
  document.getElementById(SKIN_DEMO_BANNER_ID)?.remove();
}
