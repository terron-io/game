import { isNativeApp } from "./Platform";

// terron: короткая тактильная отдача в НАТИВНОМ приложении (iOS Taptic / Android
// вибро). Зовём рантайм-прокси Capacitor (window.Capacitor.Plugins.Haptics),
// чтобы веб-сборка НЕ зависела от плагина: натив-плагин добавляется отдельно при
// сборке приложения (`npm i @capacitor/haptics && npx cap sync ios android`).
// На сайте-в-браузере — no-op (isNativeApp() === false). Никогда не роняет UI.
type Buzz = "light" | "medium" | "heavy";

export function buzz(kind: Buzz = "light"): void {
  if (!isNativeApp()) return;
  try {
    const haptics = (
      window as unknown as {
        Capacitor?: {
          Plugins?: { Haptics?: { impact?: (o: unknown) => void } };
        };
      }
    ).Capacitor?.Plugins?.Haptics;
    if (haptics?.impact) {
      // ImpactStyle enum плагина = строки HEAVY/MEDIUM/LIGHT.
      const style =
        kind === "heavy" ? "HEAVY" : kind === "medium" ? "MEDIUM" : "LIGHT";
      haptics.impact({ style });
      return;
    }
    // Фоллбэк (Android WebView без плагина): короткая вибрация Web-API.
    (navigator as unknown as { vibrate?: (ms: number) => void }).vibrate?.(
      kind === "heavy" ? 45 : kind === "medium" ? 25 : 15,
    );
  } catch {
    /* тактилка не критична */
  }
}

// terron 07.10: вибро-«рисунки» для ядерок (просьба владельца: «навибрировать
// процесс старта и взрыва»). Шаг = [сила, пауза перед следующим шагом, мс].
// Импульсы, а не одна длинная вибрация: у Taptic/Android-вибро это читается
// как нарастающий гул (старт) и раскат с затуханием (взрыв).
type Step = readonly [Buzz, number];

export const NUKE_LAUNCH_PATTERN: readonly Step[] = [
  ["light", 90],
  ["light", 70],
  ["medium", 60],
  ["medium", 50],
  ["heavy", 0],
];

export const NUKE_BLAST_PATTERN: readonly Step[] = [
  ["heavy", 40],
  ["heavy", 120],
  ["medium", 160],
  ["light", 220],
  ["light", 0],
];

const HAPTICS_OFF_KEY = "terron_haptics_off";

/** Выключено правилом с сервера (/app/android/config) или самим игроком. */
export function hapticsDisabled(): boolean {
  try {
    return localStorage.getItem(HAPTICS_OFF_KEY) === "1";
  } catch {
    return false;
  }
}

export function setHapticsDisabled(off: boolean): void {
  try {
    if (off) localStorage.setItem(HAPTICS_OFF_KEY, "1");
    else localStorage.removeItem(HAPTICS_OFF_KEY);
  } catch {
    /* нет хранилища — живём с включённой */
  }
}

let patternBusyUntil = 0;

export function buzzPattern(steps: readonly Step[]): void {
  if (!isNativeApp() || hapticsDisabled()) return;
  const now = Date.now();
  // Несколько ядерок в один тик — один рисунок, а не каша из наложенных.
  if (now < patternBusyUntil) return;
  let at = 0;
  for (const [kind, gap] of steps) {
    setTimeout(() => buzz(kind), at);
    at += gap;
  }
  patternBusyUntil = now + at + 80;
}
