import {
  AimLayout,
} from "../core/game/UserSettings";
import { L } from "./Utils";

/**
 * Подписи схем управления — ОДИН список на настройки матча и на лабораторию
 * /ui (иначе переключатели разъедутся по набору и названиям).
 * Подписи — функции: L() в константе модуля фиксирует язык до его выбора.
 */
export const AIM_LAYOUT_LABELS: [AimLayout, () => string][] = [
  ["classic", () => L("Классика", "Classic")],
  ["thumb", () => L("Под пальцем", "Thumb")],
  ["strip", () => L("Полоса", "Strip")],
  ["g", () => L("Г-панель", "L-pad")],
  ["flanks", () => L("Два фланга", "Two flanks")],
  ["fan", () => L("Веер", "Fan")],
];

/** Короткое пояснение схемы — для подсказки в лаборатории. */
export function aimLayoutHint(id: AimLayout): string {
  switch (id) {
    case "classic":
      return L(
        "Как сейчас: радиал по тапу, панель постройки внизу.",
        "Current: radial on tap, build bar at the bottom.",
      );
    case "thumb":
      return L(
        "Прицел + главное действие клетки большой кнопкой под пальцем, рядом — следующие.",
        "Crosshair + the tile's main action as a big thumb button, next ones around it.",
      );
    case "strip":
      return L(
        "Прицел + одна строка кнопок по контексту клетки внизу.",
        "Crosshair + one row of context buttons at the bottom.",
      );
    case "g":
      return L(
        "Прицел + сетка всех кнопок контекста, ульта колонкой.",
        "Crosshair + grid of all context buttons, ultimate as a column.",
      );
    case "flanks":
      return L(
        "Стройка слева, атаки справа — обе сразу.",
        "Builds on the left, attacks on the right — both at once.",
      );
    case "fan":
      return L(
        "Кнопки веером в правом нижнем углу.",
        "Buttons fanned out in the bottom-right corner.",
      );
  }
}

/**
 * terron 15.10 вечер (владелец: «подсказку в центре — в опции, базово выкл»):
 * подпись клетки под прицелом («пустошь · ничья — можно занять»). Цвет прицела
 * и так говорит, чья клетка; подпись закрывала карту рядом с целью.
 */
const CTX_LABEL_KEY = "terron_aim_ctx_label";

export function aimCtxLabelOn(): boolean {
  try {
    return localStorage.getItem(CTX_LABEL_KEY) === "1";
  } catch {
    return false;
  }
}

export function setAimCtxLabel(on: boolean): void {
  try {
    if (on) localStorage.setItem(CTX_LABEL_KEY, "1");
    else localStorage.removeItem(CTX_LABEL_KEY);
  } catch {
    /* приватный режим — подпись просто не запомнится */
  }
}

/** Схемы для настроек матча: «Классика» и «Быстрое» (thumb). */
export function aimLayoutsForSettings(): [AimLayout, () => string][] {
  // terron 16.10 (владелец: «управление — классика и наше, наше назови
  // быстрое»): в настройках матча два варианта — и на деве, и на проде.
  // Остальные схемы живут в лаборатории /ui.
  return [
    ["classic", () => L("Классика", "Classic")],
    ["thumb", () => L("Быстрое", "Quick")],
  ];
}
