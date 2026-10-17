// terron 10.10: ВХОД ПОП-АПОМ ТАМ, ГДЕ ОН НУЖЕН.
//
// Было (репорт владельца): гость жмёт пакет алмазов → окно «войди» → кнопка
// уводит на страницу аккаунта → после входа надо снова искать магазин. Три
// шага там, где человек уже решил платить. Теперь форма входа — та же
// карточка, что на странице аккаунта (`<account-settings compact>`), — встаёт
// поверх текущей страницы. Вход по почте и Google перезагружают страницу на
// ТОМ ЖЕ адресе, так что игрок остаётся там, где был.
//
// ⚠️ AccountSettings импортируется статически: он и так в основном бандле
// (Main → AccountModal). Динамический импорт статически загруженного модуля
// режет чанки и уже ронял дев (память dynamic-import-static-module-chunk-cycle).
import "./AccountSettings";
import { L } from "./Utils";

let openOverlay: HTMLElement | null = null;

/** Показать форму входа поверх страницы. `reason` — зачем входить (одна строка). */
export function openLoginPopup(reason?: string): void {
  if (openOverlay?.isConnected) return;
  const overlay = document.createElement("div");
  overlay.className = "login-popup";
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:100001;display:flex;align-items:center;" +
    "justify-content:center;background:rgba(0,0,0,.55);backdrop-filter:blur(2px);" +
    "padding:16px;overflow-y:auto";
  const card = document.createElement("div");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.style.cssText =
    "position:relative;width:min(100%,420px);max-height:calc(100dvh - 32px);overflow-y:auto;" +
    "background:var(--t-bg,#efe6c8);color:var(--t-ink,#2b2a24);padding:18px 16px 16px;" +
    "box-shadow:0 20px 60px rgba(0,0,0,.5);font:500 14px/1.45 'Golos Text',system-ui,sans-serif";

  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    overlay.remove();
    openOverlay = null;
  };
  const onKey = (ev: KeyboardEvent) => {
    // поверх может лежать текст соглашения (LegalModal) — Esc закрывает его
    if (ev.key === "Escape" && !document.querySelector(".terron-legal-overlay"))
      close();
  };

  const x = document.createElement("button");
  x.className = "login-popup-close";
  x.setAttribute("aria-label", L("Закрыть", "Close"));
  x.textContent = "✕";
  x.style.cssText =
    "position:absolute;top:6px;right:8px;background:none;border:none;box-shadow:none;" +
    "font-size:18px;line-height:1;cursor:pointer;color:inherit;padding:6px";
  x.addEventListener("click", close);
  card.appendChild(x);

  if (reason) {
    const head = document.createElement("div");
    head.className = "login-popup-reason";
    head.textContent = reason;
    head.style.cssText =
      "font-weight:600;margin:0 26px 12px 2px;text-align:left";
    card.appendChild(head);
  }

  const form = document.createElement("account-settings");
  form.setAttribute("compact", "");
  // вошли мимо формы (площадка, другая вкладка) — поп-ап больше не нужен
  form.addEventListener("login-popup-done", close);
  card.appendChild(form);

  overlay.appendChild(card);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(overlay);
  openOverlay = overlay;
}
