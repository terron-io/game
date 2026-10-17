/**
 * terron 15.10: ПАНЕЛЬ ЛАБОРАТОРИИ УПРАВЛЕНИЯ `/ui`.
 *
 * Переключает схему управления ПРЯМО В МАТЧЕ (без настроек и перезапуска):
 * AimControl читает схему из UserSettings на каждом ходе, так что смена видна
 * сразу. Плюс симулятор чата, новый матч с бесконечными ресурсами и подсказка,
 * как включить телефонный режим в Chrome (из страницы его не включить —
 * DevTools закрыты для скриптов).
 *
 * ⚠️ Обычный DOM, без Lit и без записи в index.html — как VisualSwitcher:
 * панель живёт только в лаборатории.
 * ⚠️ Горячих клавиш нет: цифры в матче строят здания.
 */

import { AimLayout, UserSettings } from "../../core/game/UserSettings";
import {
  AIM_LAYOUT_LABELS,
  aimCtxLabelOn,
  aimLayoutHint,
  setAimCtxLabel,
} from "../AimLayouts";
import { simChatRunning, startSimChat, stopSimChat } from "../SimChat";
import { getCurrentLang, L } from "../Utils";

const PANEL_ID = "terron-ui-lab";
const STYLE_ID = "terron-ui-lab-css";
const COLLAPSED_KEY = "terron_ui_lab_collapsed";

let root: HTMLElement | null = null;
const settings = new UserSettings();

function collapsedByDefault(): boolean {
  try {
    const v = localStorage.getItem(COLLAPSED_KEY);
    if (v !== null) return v === "1";
  } catch {
    /* ignore */
  }
  // на телефоне панель не должна с порога закрывать полкарты
  return window.innerWidth < 700;
}

function injectCss(): void {
  if (document.getElementById(STYLE_ID) !== null) return;
  const el = document.createElement("style");
  el.id = STYLE_ID;
  el.textContent = `
#${PANEL_ID}{position:fixed;left:6px;top:64px;max-height:calc(100vh - 80px);overflow:auto;z-index:3000;width:208px;
  font:12px/1.35 "Golos Text",system-ui,sans-serif;color:#eae6dc;
  background:rgba(12,14,18,.86);border:1px solid rgba(255,255,255,.16);
  box-shadow:0 8px 24px rgba(0,0,0,.45);user-select:none;pointer-events:auto}
#${PANEL_ID}.ul-collapsed{width:auto}
#${PANEL_ID}.ul-collapsed .ul-body{display:none}
#${PANEL_ID} .ul-head{display:flex;justify-content:space-between;gap:8px;
  padding:7px 9px;cursor:pointer;font:600 11px/1 Oswald,system-ui,sans-serif;
  letter-spacing:.1em;text-transform:uppercase}
#${PANEL_ID} .ul-body{padding:6px;display:flex;flex-direction:column;gap:4px;
  border-top:1px solid rgba(255,255,255,.12)}
#${PANEL_ID} .ul-cap{font-size:10px;opacity:.55;letter-spacing:.06em;
  text-transform:uppercase;margin:4px 2px 0}
#${PANEL_ID} button{all:unset;box-sizing:border-box;display:block;width:100%;
  padding:6px 8px;background:rgba(255,255,255,.05);border:1px solid transparent;
  cursor:pointer;color:#eae6dc}
#${PANEL_ID} button:hover{background:rgba(255,255,255,.1)}
#${PANEL_ID} button.ul-on{border-color:#d9a441;background:rgba(217,164,65,.18)}
#${PANEL_ID} button small{display:block;opacity:.6;font-size:10px;margin-top:2px}
#${PANEL_ID} .ul-hint{display:none;padding:7px 8px;background:#1b1f16;
  border:1px solid #3c4630;font-size:11px;line-height:1.45}
#${PANEL_ID} .ul-phone:hover + .ul-hint,
#${PANEL_ID} .ul-hint.ul-show{display:block}
#${PANEL_ID} kbd{font:600 10px monospace;padding:0 3px;border:1px solid #555;
  background:#222}
`;
  document.head.appendChild(el);
}

function phoneHint(): string {
  const mac = /Mac/i.test(navigator.platform);
  const open = mac ? "<kbd>⌥</kbd><kbd>⌘</kbd><kbd>I</kbd>" : "<kbd>F12</kbd>";
  const dev = mac
    ? "<kbd>⇧</kbd><kbd>⌘</kbd><kbd>M</kbd>"
    : "<kbd>Ctrl</kbd><kbd>⇧</kbd><kbd>M</kbd>";
  return L(
    `Телефон в Chrome: открой DevTools ${open}, затем ${dev} — режим устройства. Сверху выбери модель (iPhone 12 Pro и т. п.) и обнови страницу (F5) — игра поймёт, что это тач. Из страницы этот режим не включить: DevTools закрыты для скриптов.`,
    `Phone in Chrome: open DevTools ${open}, then ${dev} — device mode. Pick a model at the top (iPhone 12 Pro etc.) and reload (F5) so the game detects touch. A page cannot switch this on itself: DevTools are closed to scripts.`,
  );
}

function newMatchUrl(layout: AimLayout, inf: boolean): string {
  const q = new URLSearchParams(window.location.search);
  q.set("ui", layout);
  if (inf) q.delete("res");
  else q.set("res", "normal");
  return "/ui?" + q.toString();
}

function render(): void {
  if (root === null) return;
  const cur = settings.aimLayout();
  const layouts = AIM_LAYOUT_LABELS.map(
    ([id, label]) =>
      `<button data-layout="${id}" class="${cur === id ? "ul-on" : ""}" title="${aimLayoutHint(id).replace(/"/g, "&quot;")}">${label()}${
        cur === id ? `<small>${aimLayoutHint(id)}</small>` : ""
      }</button>`,
  ).join("");
  const chat = simChatRunning();
  const tip = aimCtxLabelOn();
  root.innerHTML = `
<div class="ul-head" data-act="toggle"><span>${L("UI · лаборатория", "UI · lab")}</span><span>${
    root.classList.contains("ul-collapsed") ? "▸" : "▾"
  }</span></div>
<div class="ul-body">
  <div class="ul-cap">${L("Схема управления", "Control scheme")}</div>
  ${layouts}
  <div class="ul-cap">${L("Матч", "Match")}</div>
  <button data-act="chat" class="${chat ? "ul-on" : ""}">${L("Симулятор чата", "Chat simulator")}: ${
    chat ? L("вкл", "on") : L("выкл", "off")
  }</button>
  <button data-act="tip" class="${tip ? "ul-on" : ""}">${L("Подпись клетки у прицела", "Tile label at crosshair")}: ${
    tip ? L("вкл", "on") : L("выкл", "off")
  }</button>
  <button data-act="new-inf">${L("Новый матч", "New match")}<small>${L("как /test: ∞ ресурсы, ×2 скорость", "like /test: ∞ resources, ×2 speed")}</small></button>
  <button data-act="new">${L("Новый матч (честный)", "New match (fair)")}<small>${L("обычные ресурсы и скорость", "normal resources and speed")}</small></button>
  <button data-act="phone" class="ul-phone">📱 ${L("Как открыть как на телефоне", "How to view as a phone")}</button>
  <div class="ul-hint">${phoneHint()}</div>
</div>`;
}

function onClick(e: MouseEvent): void {
  const t = (e.target as HTMLElement).closest(
    "[data-layout],[data-act]",
  ) as HTMLElement | null;
  if (t === null || root === null) return;
  e.stopPropagation();
  const layout = t.dataset.layout as AimLayout | undefined;
  if (layout) {
    settings.setAimLayout(layout);
    // на телефоне развёрнутая панель закрывает саму схему — сворачиваем
    if (window.innerWidth < 700) root.classList.add("ul-collapsed");
    render();
    return;
  }
  switch (t.dataset.act) {
    case "toggle": {
      const c = !root.classList.contains("ul-collapsed");
      root.classList.toggle("ul-collapsed", c);
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? "1" : "0");
      } catch {
        /* ignore */
      }
      render();
      return;
    }
    case "chat":
      if (simChatRunning()) stopSimChat();
      else startSimChat(getCurrentLang);
      render();
      return;
    case "tip":
      setAimCtxLabel(!aimCtxLabelOn());
      render();
      return;
    case "new":
    case "new-inf":
      window.location.assign(
        newMatchUrl(settings.aimLayout(), t.dataset.act === "new-inf"),
      );
      return;
    case "phone":
      // на таче ховера нет — подсказка по тапу
      root.querySelector(".ul-hint")?.classList.toggle("ul-show");
      return;
  }
}

export function mountUiLabPanel(): void {
  if (root !== null && document.body.contains(root)) return;
  injectCss();
  root = document.createElement("div");
  root.id = PANEL_ID;
  if (collapsedByDefault()) root.classList.add("ul-collapsed");
  // клик по панели не должен уходить в карту (перенос прицела, радиал)
  for (const ev of [
    "pointerdown",
    "pointerup",
    "mousedown",
    "mouseup",
    "touchstart",
  ]) {
    root.addEventListener(ev, (e) => e.stopPropagation());
  }
  root.addEventListener("click", onClick);
  document.body.appendChild(root);
  // панель монтируется раньше словаря — перерисуем, когда он приедет
  window.addEventListener("terron-lang-loaded", render);
  if (!simChatRunning()) startSimChat(getCurrentLang);
  render();
}

export function unmountUiLabPanel(): void {
  window.removeEventListener("terron-lang-loaded", render);
  stopSimChat();
  root?.remove();
  root = null;
}
