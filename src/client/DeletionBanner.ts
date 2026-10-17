// terron 12.10: ПЛАШКА УДАЛЕНИЯ АККАУНТА (решение владельца 12.10).
//
// Пока идёт удаление, она ВИСИТ (а не всплывает тостом): «запущено удаление» и
// кнопка отмены. Вход позже 48 ч после подтверждения сервер считает
// передумыванием и отменяет удаление сам — тогда плашка меняется на «выполнен
// вход в аккаунт, направленный на удаление, удаление отменено» и висит, пока её
// не закроют. Сервер — platform-api/src/accountDeletion.ts (cancelOnActivity).
//
// Плашка живёт ТОЛЬКО на главном экране (решение владельца: «в игре не надо,
// на главном за глаза, чтобы не мешало меню»): в потоке страницы, в слоте
// #terron-deletion-slot над строкой входа (PlayPage) — ничего не перекрывает, а
// в рамке площадки (каталоги) встаёт на место скрытых там новостей. Ушёл на
// другую страницу или в матч — слот прячется вместе с главной. Экран /account/delete после заявки или отмены шлёт
// DELETION_CHANGED_EVENT — плашка перечитывает состояние.
import {
  cancelAccountDeletion,
  getDeletionState,
  type DeletionState,
} from "./Api";
import { toast } from "./Toast";
import { getCurrentLang, L } from "./Utils";

export const DELETION_CHANGED_EVENT = "terron-deletion-changed";
const ID = "terron-deletion-banner";
const SEEN_KEY = "terron-deletion-cancel-seen";

type View =
  | { kind: "none" }
  | { kind: "pending" }
  | { kind: "scheduled"; date: string; graceEnd: string | null }
  | { kind: "cancelledByActivity"; at: string };

let view: View = { kind: "none" };
let started = false;

function fmt(iso: string, withTime: boolean): string {
  const d = new Date(iso);
  const loc = getCurrentLang() === "ru" ? "ru-RU" : "en-GB";
  return withTime
    ? d.toLocaleString(loc, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString(loc, { day: "numeric", month: "long", year: "numeric" });
}

function seenCancel(): string {
  try {
    return localStorage.getItem(SEEN_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Что показать по ответу сервера — чистая функция под тест. */
export function deletionBannerView(st: DeletionState | null, seen: string): View {
  if (!st) return { kind: "none" };
  const a = st.active;
  if (a?.status === "pending") return { kind: "pending" };
  if (a?.status === "scheduled" && a.scheduledFor) {
    const graceMs = (st.activityGraceHours ?? 48) * 3600 * 1000;
    const graceEnd = a.confirmedAt
      ? new Date(new Date(a.confirmedAt).getTime() + graceMs).toISOString()
      : null;
    return { kind: "scheduled", date: a.scheduledFor, graceEnd };
  }
  if (st.activityCancelledAt && st.activityCancelledAt !== seen) {
    return { kind: "cancelledByActivity", at: st.activityCancelledAt };
  }
  return { kind: "none" };
}

export function initDeletionBanner(): void {
  if (started || typeof document === "undefined") return;
  started = true;
  window.addEventListener(DELETION_CHANGED_EVENT, () => void refresh());
  // Вошёл в матч — убрали; вышел в меню — вернули.
  new MutationObserver(() => render()).observe(document.body, {
    attributes: true,
    attributeFilter: ["class"],
  });
  void refresh();
}

async function refresh(): Promise<void> {
  view = deletionBannerView(await getDeletionState(), seenCancel());
  render();
}

function mkBtn(label: string, primary: boolean): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.style.cssText =
    "padding:4px 10px;border:2px solid #2b2a24;cursor:pointer;" +
    "font:700 11px 'Oswald',system-ui,sans-serif;text-transform:uppercase;" +
    (primary ? "background:#2b2a24;color:#fdfcf7" : "background:transparent;color:#2b2a24");
  return b;
}

let slotTries = 0;

function render(): void {
  const existing = document.getElementById(ID);
  const inGame = document.body?.classList.contains("in-game");
  if (view.kind === "none" || inGame) {
    existing?.remove();
    return;
  }
  const slot = document.getElementById("terron-deletion-slot");
  if (!slot) {
    // Главная ещё не отрисовалась — подождём её немного.
    if (slotTries++ < 40) setTimeout(render, 500);
    return;
  }
  const key = JSON.stringify(view);
  if (existing?.dataset.key === key) return; // то же состояние — не мигать
  existing?.remove();

  const box = document.createElement("div");
  box.id = ID;
  box.dataset.key = key;
  box.setAttribute("role", "status");
  const danger = view.kind !== "cancelledByActivity";
  box.style.cssText =
    "width:100%;box-sizing:border-box;margin:0 0 10px;" +
    "display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;" +
    `background:${danger ? "#fbeee9" : "#eef6e8"};color:#2b2a24;` +
    `border:2px solid ${danger ? "#a8432b" : "#3f6b2a"};padding:6px 10px;` +
    "font:500 12.5px/1.4 'Golos Text',system-ui,sans-serif";
  const msg = document.createElement("div");
  msg.style.cssText = "flex:1 1 240px";

  if (view.kind === "cancelledByActivity") {
    const at = view.at;
    msg.textContent = L(
      "Выполнен вход в аккаунт, направленный на удаление, — удаление отменено.",
      "You signed in to an account scheduled for deletion — the deletion was cancelled.",
    );
    const close = mkBtn("✕", false);
    close.setAttribute("aria-label", L("Закрыть", "Close"));
    close.onclick = () => {
      try {
        localStorage.setItem(SEEN_KEY, at);
      } catch {
        /* без хранилища плашка вернётся на следующей загрузке — не страшно */
      }
      view = { kind: "none" };
      render();
    };
    box.append(msg, close);
  } else {
    if (view.kind === "pending") {
      msg.textContent = L(
        "Запрошено удаление аккаунта — ждём подтверждения из письма.",
        "Account deletion requested — waiting for confirmation from the email.",
      );
    } else {
      const date = fmt(view.date, false);
      const grace = view.graceEnd ? fmt(view.graceEnd, true) : null;
      msg.textContent = grace
        ? L(
            `Запущено удаление аккаунта: ${date}. Вход в аккаунт после ${grace} отменит удаление.`,
            `Account deletion is in progress: ${date}. Signing in after ${grace} cancels it.`,
          )
        : L(`Запущено удаление аккаунта: ${date}.`, `Account deletion is in progress: ${date}.`);
    }
    const abort = mkBtn(
      view.kind === "pending" ? L("Отозвать", "Withdraw") : L("Отменить удаление", "Cancel deletion"),
      true,
    );
    abort.onclick = async () => {
      abort.disabled = true;
      const ok = await cancelAccountDeletion();
      abort.disabled = false;
      if (!ok) {
        toast(L("Не получилось отменить. Попробуй ещё раз.", "Could not cancel. Try again."), "error");
        return;
      }
      toast(L("Удаление отменено", "Deletion cancelled"), "success");
      window.dispatchEvent(new CustomEvent(DELETION_CHANGED_EVENT));
    };
    box.append(msg, abort);
  }
  slot.appendChild(box);
}
