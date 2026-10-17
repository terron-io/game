import { html, LitElement, TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  cancelAccountDeletion,
  getDeletionState,
  getMyProfile,
  invalidateUserMe,
  requestAccountDeletion,
  updateMe,
  type DeletionReason,
  type DeletionState,
  type TerronProfile,
} from "./Api";
import {
  loginWithCode,
  loginWithApple,
  loginWithGoogle,
  logOut,
  notifyAuthChanged,
  sendMagicLink,
} from "./Auth";
import { platformIcon, platformLabel } from "./components/ui/platformBadge";
import {
  androidGoogleIdToken,
  googleSignInMode,
  mountGoogleButton,
} from "./GoogleSignIn";
import {
  platformAlreadyAuthorized,
  platformLoginPending,
  platformAuthAvailable,
  platformSignIn,
} from "./PlatformAuth";
import {
  GUEST_PROGRESS_EVENT,
  guestProgressNow,
  loadGuestProgress,
} from "./GuestProgress";
import { Host } from "./PlatformHost";
import { platformLoginPreview } from "./PlatformLoginPreview";
import { confirmDialog, toast } from "./Toast";
import type { UsernameInput } from "./UsernameInput";
import {
  brandDisplay,
  getCurrentLang,
  L,
  onPlatformSurface,
  translateText,
} from "./Utils";

/** Игра открыта внутри iframe площадки (Яндекс.Игры/VK/…). Класс ставит
 *  index.html синхронно, ещё до загрузки SDK — годится для первого рендера.
 *  Требование модерации: внутри площадки СВОЕЙ формы входа быть не должно. */
function isOnGamePlatform(): boolean {
  return Host.inPlatformFrame();
}

/** terron: документы открываем модалкой — не уводим игрока из игры (LegalModal).
 *  ⚠️ У ссылок стоит `data-hard-nav`: внутри площадки перехватчик ссылок
 *  (SoftNavigate) срабатывает в capture-фазе РАНЬШЕ этого обработчика и уводил
 *  адрес на /privacy. Переход всё равно отменяется нашим preventDefault. */
function openLegal(e: Event, doc: "privacy" | "terms"): void {
  e.preventDefault();
  void import("./LegalModal").then(({ openLegalDoc }) => openLegalDoc(doc));
}

/**
 * Тело экрана аккаунта — ТОЛЬКО данные входа и настройки (имя, slug, выход).
 * Используется и как первый таб настроек (/settings), и как страница /account.
 * Стиль — общие .t-* классы из terron-theme.css.
 */
@customElement("account-settings")
export class AccountSettings extends LitElement {
  @state() private email = "";
  @state() private code = "";
  @state() private sent = false; // письмо отправлено → показываем поле кода
  @state() private sending = false;
  @state() private resendIn = 0; // секунды до повторной отправки
  private resendTimer?: number;
  @state() private loading = false;
  @state() private profile: TerronProfile | null = null;
  @state() private editName = "";
  @state() private editSlug = "";
  @state() private saveError = "";
  @state() private saved = false;
  @state() private saving = false;
  // согласие с условиями — базово включено (юзер может снять).
  // Apple UGC 1.2: активное согласие — по умолчанию НЕ отмечено, юзер сам ставит.
  @state() private acceptTerms = false;
  // terron 14.10: мигнуть галочкой согласия, когда жмут вход без неё.
  @state() private termsNudge = 0;
  @state() private platformLoggingIn = false;
  @state() private googleBusy = false;
  // под-раздел из /account/<view>: "delete" → страница удаления (только залогиненным).
  @property({ type: String }) view = "";
  // terron 12.10: состояние страницы удаления (/account/delete).
  @state() private delState: DeletionState | null = null;
  @state() private delLoadFailed = false;
  private delLoading = false;
  @state() private delReason: DeletionReason | null = null;
  @state() private delText = "";
  @state() private delPhrase = "";
  @state() private delBusy = false;
  @state() private delError = "";
  /** terron 10.10: поп-ап входа (LoginPopup.ts) — только карточка входа, без
   *  айдентики, списка «что даёт аккаунт» и сброса сессии. */
  @property({ type: Boolean }) compact = false;

  createRenderRoot() {
    return this; // light DOM → тема применяется
  }

  connectedCallback() {
    super.connectedCallback();
    void this.load();
    // SDK площадки поднимается асинхронно: экран мог отрисоваться раньше и
    // остаться без кнопки входа. Перерисовываемся, когда он готов.
    window.addEventListener("gp-ready", this.onGpReady);
    window.addEventListener("gp-login", this.onGpReady);
    // То же для площадок не-GamePush: их SDK готов позже первой отрисовки, и
    // без этого кнопка входа не появлялась вовсе (репорт владельца 30.08).
    window.addEventListener("platform-auth-ready", this.onGpReady);
    // Сессию гасят и МИМО этой страницы (выход на площадке, сверка на старте) —
    // без подписки тут оставалась форма уже мёртвого аккаунта (ТЗ 31.07).
    window.addEventListener("terron-auth-changed", this.onGpReady);
    // Крутилка на ВЕСЬ вход, откуда бы он ни стартовал: вход через окно
    // площадки идёт мимо наших кнопок, и без сигналов SDK экран молчал
    // 2 секунды (репорт владельца 01.08).
    window.addEventListener("gp-login-pending", this.onLoginPending);
    window.addEventListener("gp-login-done", this.onLoginDone);
    window.addEventListener(GUEST_PROGRESS_EVENT, this.onGuestProgress);
    void loadGuestProgress();
  }

  private onGuestProgress = () => this.requestUpdate();

  private onLoginPending = () => {
    this.platformLoggingIn = true;
  };
  private onLoginDone = () => {
    this.platformLoggingIn = false;
  };

  private onGpReady = () => {
    this.requestUpdate();
    void this.load();
  };

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.resendTimer) clearInterval(this.resendTimer);
    window.removeEventListener("gp-ready", this.onGpReady);
    window.removeEventListener("gp-login", this.onGpReady);
    window.removeEventListener("platform-auth-ready", this.onGpReady);
    window.removeEventListener("terron-auth-changed", this.onGpReady);
    window.removeEventListener("gp-login-pending", this.onLoginPending);
    window.removeEventListener("gp-login-done", this.onLoginDone);
    window.removeEventListener(GUEST_PROGRESS_EVENT, this.onGuestProgress);
  }

  private startResendCooldown(sec = 45): void {
    this.resendIn = sec;
    if (this.resendTimer) clearInterval(this.resendTimer);
    this.resendTimer = window.setInterval(() => {
      this.resendIn -= 1;
      if (this.resendIn <= 0) {
        clearInterval(this.resendTimer);
        this.resendTimer = undefined;
        this.resendIn = 0;
      }
    }, 1000);
  }

  render(): TemplateResult {
    // поп-ап входа (LoginPopup) открывают только гостю — форму рисуем сразу,
    // без «Загрузка…»
    if (this.loading && this.compact) return this.renderLoginOptions();
    if (this.loading) {
      // ⚠️ ВНУТРИ ПЛОЩАДКИ ПУСТОГО ЭКРАНА БЫТЬ НЕ ДОЛЖНО. Автовход идёт сам и на
      // телефоне занимает секунды, а игрок за это время видел три разных экрана
      // подряд: голое «Загрузка…» → каркас со «Входим…» → аккаунт (скрины
      // владельца 09.09: «всё ну очень не плавно»). Рисуем сразу тот же каркас,
      // что и после загрузки, — меняется только его карточка входа.
      if (onPlatformSurface()) return html`<div class="t-page">
        ${this.renderLoginOptions()}
      </div>`;
      return html`<div class="t-page">
        <div class="t-muted">${L("Загрузка…", "Loading…")}</div>
      </div>`;
    }
    // /account/delete — страница удаления ТОЛЬКО для залогиненных; гость → форма входа.
    if (this.view === "delete") {
      return html`<div class="t-page">
        ${this.profile ? this.renderDeleteView() : this.renderLoginOptions()}
      </div>`;
    }
    if (this.compact) {
      if (this.profile) {
        // уже вошли (мимо формы) — закрыть поп-ап; не из самого render
        queueMicrotask(() =>
          this.dispatchEvent(new CustomEvent("login-popup-done", { bubbles: true })),
        );
        return html``;
      }
      return this.renderLoginOptions();
    }
    return html`<div class="t-page">
      ${this.profile ? this.renderSettings() : this.renderLoginOptions()}
    </div>`;
  }

  /** Карточка входа — одна и та же на странице аккаунта и в поп-апе. */
  private renderLoginCard(): TemplateResult {
    return html`
          <!-- карточка входа -->
          <div
            style="flex:1 1 290px;min-width:260px;background:var(--t-parchment,#fff);border:1px solid var(--t-ink,#2b2a24);box-shadow:var(--t-shadow);padding:18px"
          >
            <p
              class="t-muted"
              style="margin-bottom:14px;text-align:center;font-size:13px"
            >
              ${translateText("account_modal.sign_in_desc")}
            </p>
            <!-- terron: вход через Discord временно отключён (бэкенд 404). -->
            <!-- ⚠️ ПЛОЩАДКА БЕЗ СВОЕГО ВХОДА = ПУСТАЯ КАРТОЧКА. Раньше условие
                 было просто «мы на площадке», и там, где платформенный вход
                 невозможен (наш сервер не может подтвердить игрока), человек
                 видел текст без единой кнопки — войти нельзя вообще никак
                 (репорт владельца 30.08 из их QA-инструмента). Теперь в таком
                 случае показываем ОБЫЧНЫЙ вход по почте: он наш собственный,
                 работает везде и никуда игрока не уводит. -->
            ${platformAlreadyAuthorized() && !platformAuthAvailable()
              ? this.renderPlatformKnowsYou()
              : isOnGamePlatform() && platformAuthAvailable()
                ? this.renderPlatformLogin()
                : html`
                    ${this.sent
                      ? this.renderCodeStage()
                      : this.renderEmailStage()}
                    ${this.sent ? "" : this.renderGoogle()}
                    ${this.sent ? "" : this.renderApple()}
                    ${this.sent ? "" : this.renderTerms()}

                    <!-- успокаивающий текст: вход у НАС, не «хз где» -->
                    <div
                      class="t-muted"
                      style="font-size:11.5px;line-height:1.5;margin-top:14px;text-align:center"
                    >
                      ${L(
                        "Без пароля. Вход по коду из письма — прямо на TERRON.io, не через сторонние сервисы. Хранится только почта; играть можно и без аккаунта.",
                        "No password. Sign in with an email code — right on TERRON.io, no third parties. We store only your email; you can play without an account.",
                      )}
                    </div>
                  `}
          </div>
    `;
  }

  // terron 12.10: страница «Удаление аккаунта» — заявка в самой игре.
  // Почтовый аккаунт: причина → письмо со ссылкой → 30 дней срока, на 25-й день
  // напоминание; молчание = удаляем (решение владельца 12.10). Аккаунт с площадки
  // (почты нет): причина + фраза «удалить» → срок идёт сразу. Отмена — кнопкой
  // здесь или ссылкой из письма. Сервер — platform-api/src/accountDeletion.ts.
  private renderDeleteView(): TemplateResult {
    const back = html`<button
      class="t-btn ghost"
      @click=${() => {
        this.view = "";
        history.replaceState(history.state, "", "/account");
      }}
    >
      ${L("Назад", "Back")}
    </button>`;
    const st = this.delState;
    if (!st) {
      return html`<h3 class="t-h3" style="margin-top:0">
          ${L("Удаление аккаунта", "Delete account")}
        </h3>
        <div class="t-muted">
          ${this.delLoadFailed
            ? L(
                "Не удалось загрузить. Проверь соединение и открой страницу ещё раз.",
                "Could not load. Check your connection and reopen the page.",
              )
            : L("Загрузка…", "Loading…")}
        </div>
        <div style="margin-top:18px">${back}</div>`;
    }
    if (st.active) return this.renderDeletionActive(st, back);

    const reasons: [DeletionReason, string][] = [
      ["not_playing", L("Больше не играю", "I don't play anymore")],
      ["privacy", L("Беспокоюсь о своих данных", "Privacy concerns")],
      ["too_much_time", L("Отнимает слишком много времени", "Takes too much time")],
      ["bad_experience", L("Не понравилась игра", "I didn't like the game")],
      ["new_account", L("Завожу другой аккаунт", "Making another account")],
      ["other", L("Другое", "Other")],
    ];
    const needPhrase = !st.hasEmail;
    const phraseOk = ["удалить", "delete"].includes(
      this.delPhrase.trim().toLowerCase(),
    );
    const canSubmit =
      !!this.delReason &&
      (this.delReason !== "other" || this.delText.trim().length >= 3) &&
      (!needPhrase || phraseOk) &&
      !this.delBusy;
    return html`
      <h3 class="t-h3" style="margin-top:0">
        ${L("Удаление аккаунта", "Delete account")}
      </h3>
      <p class="t-muted" style="line-height:1.6">
        ${L(
          "Удаление необратимо: прогресс, рейтинг, достижения, скины и баланс валют (ценные бумаги и кровавые алмазы) будут стёрты.",
          "Deletion is irreversible: progress, rating, achievements, skins and your currency balance (securities and blood diamonds) will be wiped.",
        )}
      </p>
      <h3 class="t-h3">${L("Как это работает", "How it works")}</h3>
      <ol class="t-muted" style="line-height:1.7;padding-left:20px">
        ${needPhrase
          ? html`<li>
              ${L(
                "Укажи причину и подтверди удаление фразой ниже.",
                "Pick a reason and confirm with the phrase below.",
              )}
            </li>`
          : html`<li>
                ${L(
                  "Укажи причину — на почту аккаунта придёт письмо со ссылкой подтверждения (действует 3 дня).",
                  "Pick a reason — we'll email a confirmation link to your account address (valid for 3 days).",
                )}
              </li>
              <li>
                ${L(
                  `После подтверждения идёт срок ${st.graceDays} дней. Первые ${st.activityGraceHours ?? 48} часа аккаунтом можно пользоваться, а вход позже отменит удаление.`,
                  `After you confirm, a ${st.graceDays}-day period starts. You can keep using the account for ${st.activityGraceHours ?? 48} hours; signing in after that cancels the deletion.`,
                )}
              </li>`}
        <li>
          ${needPhrase
            ? L(
                `Затем идёт срок ${st.graceDays} дней. Первые ${st.activityGraceHours ?? 48} часа можно играть, а вход в игру позже отменит удаление.`,
                `Then a ${st.graceDays}-day period starts. You can keep playing for ${st.activityGraceHours ?? 48} hours; opening the game after that cancels the deletion.`,
              )
            : L(
                "За 5 дней до конца срока пришлём напоминание со ссылкой отмены.",
                "5 days before the end we'll send a reminder with a cancel link.",
              )}
        </li>
        <li>
          ${L(
            "Если не отменить — аккаунт и персональные данные удаляются.",
            "If you don't cancel, the account and personal data are deleted.",
          )}
        </li>
      </ol>

      <div style="margin-top:14px;font-weight:600">
        ${L("Почему удаляешь аккаунт?", "Why are you deleting your account?")}
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px">
        ${reasons.map(
          ([id, label]) => html`<label
            style="display:flex;gap:8px;align-items:center;cursor:pointer"
          >
            <input
              type="radio"
              name="del-reason"
              .checked=${this.delReason === id}
              @change=${() => (this.delReason = id)}
            />
            <span>${label}</span>
          </label>`,
        )}
      </div>
      <textarea
        class="t-input"
        rows="3"
        maxlength="500"
        style="width:100%;margin-top:10px;resize:vertical"
        placeholder=${L(
          "Расскажи подробнее (по желанию)",
          "Tell us more (optional)",
        )}
        .value=${this.delText}
        @input=${(e: Event) =>
          (this.delText = (e.target as HTMLTextAreaElement).value)}
      ></textarea>
      ${needPhrase
        ? html`<div style="margin-top:12px">
            <div class="t-muted" style="font-size:13px;margin-bottom:6px">
              ${L(
                "У аккаунта нет почты (вход через площадку). Чтобы подтвердить, напиши слово «удалить»:",
                "Your account has no email (signed in via a platform). To confirm, type the word “delete”:",
              )}
            </div>
            <input
              class="t-input"
              style="width:100%;max-width:260px"
              autocomplete="off"
              .value=${this.delPhrase}
              @input=${(e: Event) =>
                (this.delPhrase = (e.target as HTMLInputElement).value)}
            />
          </div>`
        : html`<div class="t-muted" style="font-size:13px;margin-top:10px">
            ${L("Письмо придёт на", "The email will go to")}
            <b>${st.emailMasked ?? ""}</b>
          </div>`}
      ${this.delError
        ? html`<div style="color:#b23b3b;margin-top:10px;font-size:13px">
            ${this.delError}
          </div>`
        : ""}
      <div style="margin-top:18px;display:flex;gap:12px;flex-wrap:wrap">
        <button
          class="t-btn danger"
          ?disabled=${!canSubmit}
          @click=${() => void this.submitDeletion(needPhrase)}
        >
          ${this.delBusy
            ? L("Отправляем…", "Sending…")
            : needPhrase
              ? L("Удалить аккаунт", "Delete account")
              : L("Отправить письмо", "Send email")}
        </button>
        ${back}
      </div>
      ${this.renderDeletionFootnote()}
    `;
  }

  /** Заявка уже есть: ждёт подтверждения из письма или идёт срок. */
  private renderDeletionActive(
    st: DeletionState,
    back: TemplateResult,
  ): TemplateResult {
    const a = st.active!;
    const date = a.scheduledFor
      ? new Date(a.scheduledFor).toLocaleDateString(
          getCurrentLang() === "ru" ? "ru-RU" : "en-GB",
          { day: "numeric", month: "long", year: "numeric" },
        )
      : "";
    return html`
      <h3 class="t-h3" style="margin-top:0">
        ${L("Удаление аккаунта", "Delete account")}
      </h3>
      ${a.status === "pending"
        ? html`<p style="line-height:1.6">
            ${L(
              "Мы отправили письмо со ссылкой подтверждения на",
              "We've sent a confirmation link to",
            )}
            <b>${st.emailMasked ?? ""}</b>.
            ${L(
              "Срок пойдёт после того, как ты нажмёшь кнопку в письме. Ссылка действует 3 дня.",
              "The period starts once you press the button in the email. The link is valid for 3 days.",
            )}
          </p>`
        : html`<p style="line-height:1.6">
            ${L("Аккаунт будет удалён", "Your account will be deleted on")}
            <b>${date}</b>.
            ${L(
              "До этого дня удаление можно отменить — прогресс и баланс сохранятся. Вход в аккаунт позже чем через 48 часов после подтверждения отменит удаление сам.",
              "You can cancel until then — your progress and balance stay. Signing in more than 48 hours after confirming cancels the deletion automatically.",
            )}
          </p>`}
      ${this.delError
        ? html`<div style="color:#b23b3b;margin-top:10px;font-size:13px">
            ${this.delError}
          </div>`
        : ""}
      <div style="margin-top:18px;display:flex;gap:12px;flex-wrap:wrap">
        <button
          class="t-btn"
          ?disabled=${this.delBusy}
          @click=${() => void this.cancelDeletion()}
        >
          ${a.status === "pending"
            ? L("Отозвать заявку", "Withdraw request")
            : L("Отменить удаление", "Cancel deletion")}
        </button>
        ${back}
      </div>
      ${this.renderDeletionFootnote()}
    `;
  }

  private renderDeletionFootnote(): TemplateResult {
    return html`<div
      class="t-muted"
      style="font-size:12px;margin-top:18px;line-height:1.5"
    >
      ${L(
        "Заказы и обезличенная статистика матчей хранятся без привязки к человеку — этого требует учёт платежей. См.",
        "Orders and anonymized match statistics are kept without a link to you — payment accounting requires it. See",
      )}
      <a
        href="/privacy"
        data-hard-nav
        class="t-link"
        style="cursor:pointer"
        @click=${(e: Event) => openLegal(e, "privacy")}
        >${L("Политику конфиденциальности", "Privacy Policy")}</a
      >.
    </div>`;
  }

  private async loadDeletionState(): Promise<void> {
    if (this.delLoading) return;
    this.delLoading = true;
    this.delLoadFailed = false;
    try {
      const st = await getDeletionState();
      this.delState = st;
      this.delLoadFailed = !st;
    } finally {
      this.delLoading = false;
    }
  }

  private async submitDeletion(needPhrase: boolean): Promise<void> {
    if (!this.delReason) return;
    if (
      needPhrase &&
      !(await confirmDialog(
        L(
          "Точно удалить аккаунт? Отменить можно будет только в течение срока.",
          "Really delete your account? You can only cancel during the grace period.",
        ),
        L("Удалить", "Delete"),
        L("Нет", "No"),
      ))
    ) {
      return;
    }
    this.delBusy = true;
    this.delError = "";
    try {
      const r = await requestAccountDeletion({
        reason: this.delReason,
        reasonText: this.delText.trim(),
        confirmPhrase: needPhrase ? this.delPhrase.trim() : undefined,
      });
      if (!r.ok) {
        this.delError =
          r.reason === "phrase"
            ? L("Фраза не совпадает.", "The phrase doesn't match.")
            : r.reason === "email_failed"
              ? L(
                  "Письмо не отправилось. Попробуй позже или напиши в support@terron.io.",
                  "The email failed to send. Try later or write to support@terron.io.",
                )
              : r.reason === "rate_limited"
                ? L("Слишком часто. Подожди минуту.", "Too often. Wait a minute.")
                : L("Не получилось. Попробуй ещё раз.", "Something went wrong. Try again.");
        return;
      }
      await this.loadDeletionState();
      window.dispatchEvent(new CustomEvent("terron-deletion-changed"));
    } finally {
      this.delBusy = false;
    }
  }

  private async cancelDeletion(): Promise<void> {
    this.delBusy = true;
    this.delError = "";
    try {
      const ok = await cancelAccountDeletion();
      if (!ok) {
        this.delError = L(
          "Не получилось отменить. Попробуй ещё раз.",
          "Could not cancel. Try again.",
        );
        return;
      }
      toast(L("Удаление отменено", "Deletion cancelled"), "success");
      this.delReason = null;
      this.delText = "";
      this.delPhrase = "";
      await this.loadDeletionState();
      window.dispatchEvent(new CustomEvent("terron-deletion-changed"));
    } finally {
      this.delBusy = false;
    }
  }

  private renderSettings(): TemplateResult {
    const u = this.profile!.user;
    return html`
      <div class="t-id">
        <!-- terron 25.08: показываем САМУ аватарку, если она есть. Экран
             аккаунта рисовал ТОЛЬКО букву имени — и владелец, у которого
             аватарка с ВК уже лежала в базе, смотрел на «Р» и справедливо
             считал, что ничего не работает. Буква остаётся фолбэком. -->
        <div class="t-avatar">
          ${u.avatar
            ? html`<img
                src=${u.avatar}
                alt=""
                style="width:100%;height:100%;object-fit:cover;display:block"
              />`
            : (u.name || "?").slice(0, 1).toUpperCase()}
        </div>
        <div style="min-width:0">
          <div class="t-name">
            ${u.name}
            ${u.number
              ? html`<span
                  style="font-size:13px;font-weight:700;opacity:.5;font-family:var(--t-mono,monospace);margin-left:8px"
                  title=${L("Номер аккаунта", "Account number")}
                  >#${u.number}</span
                >`
              : ""}
          </div>
          <div class="t-slug">
            ${u.slug
              ? `@${u.slug}`
              : `#${u.number} · ${L("адрес не задан", "address not set")}`}
          </div>
        </div>
      </div>

      <h3 class="t-h3">${L("Данные входа", "Sign-in details")}</h3>
      <div class="t-stat">
        <div class="t-stat-lbl">${L("Вход через", "Sign in via")}</div>
        <div class="t-stat-val" style="font-size:16px">
          ${u.email ?? this.providerLabel(u.authProvider)}
        </div>
      </div>

      <h3 class="t-h3">${L("Настройки аккаунта", "Account settings")}</h3>
      <div class="t-field">
        <label class="t-label">${L("Отображаемое имя", "Display name")}</label>
        <input
          class="t-input"
          .value=${this.editName}
          @input=${(e: Event) => {
            this.editName = (e.target as HTMLInputElement).value;
            this.saved = false;
          }}
        />
      </div>
      <div class="t-field">
        <label class="t-label"
          >${L("Адрес профиля", "Profile address")} —
          terron.io/@${this.editSlug || u.number}</label
        >
        <input
          class="t-input"
          placeholder=${String(u.number)}
          .value=${this.editSlug}
          @input=${(e: Event) => {
            this.editSlug = (e.target as HTMLInputElement).value;
            this.saved = false;
          }}
        />
        ${(() => {
          const s = this.slugSuggestion();
          return s && s !== this.editSlug
            ? html`<div class="t-muted" style="font-size:12px;margin-top:6px">
                ${L("Не задан — открывается по", "Not set — opens via")}
                <b>#${u.number}</b>. ${L("Предложить:", "Suggest:")}
                <button
                  class="t-link"
                  style="background:none;border:none;box-shadow:none;cursor:pointer;font-size:12px;font-weight:700"
                  @click=${() => {
                    this.editSlug = s;
                    this.saved = false;
                  }}
                >
                  @${s}
                </button>
              </div>`
            : "";
        })()}
      </div>
      ${this.saveError ? html`<div class="t-err">${this.saveError}</div>` : ""}
      ${this.saved
        ? html`<div class="t-muted">${L("Сохранено ✓", "Saved ✓")}</div>`
        : ""}

      <div
        style="display:flex;align-items:center;gap:12px;margin-top:18px;flex-wrap:wrap"
      >
        <button
          class="t-btn"
          ?disabled=${this.saving}
          @click=${() => this.save()}
        >
          ${this.saving ? L("Сохранение…", "Saving…") : L("Сохранить", "Save")}
        </button>
        <a class="t-btn ghost" style="text-decoration:none" href=${u.url}>
          ${L("Открыть досье", "Open dossier")}
        </a>
        <button
          class="t-btn danger"
          style="margin-left:auto"
          @click=${() => this.handleLogout()}
        >
          ${translateText("account_modal.log_out")}
        </button>
      </div>

      <div style="margin-top:22px">
        <button
          class="t-link"
          style="background:none;border:none;box-shadow:none;cursor:pointer;color:#b23b3b;font-size:13px"
          @click=${() => {
            this.view = "delete";
            history.replaceState(history.state, "", "/account/delete");
          }}
        >
          ${L("Удалить аккаунт", "Delete account")}
        </button>
      </div>
    `;
  }

  // Предложение slug из локальной части почты (до @), очищенное под правила slug.
  private slugSuggestion(): string {
    const local = (this.profile?.user.email ?? "").split("@")[0] ?? "";
    const s = local
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "")
      .slice(0, 20);
    return s.length >= 3 ? s : "";
  }

  private async save(): Promise<void> {
    if (!this.profile) return;
    this.saveError = "";
    this.saved = false;
    this.saving = true;
    const patch: { name?: string; slug?: string } = {};
    if (this.editName !== this.profile.user.name) patch.name = this.editName;
    // slug задаём только если непустой и изменился (пустой = не трогаем, остаётся #номер)
    const s = this.editSlug.trim();
    if (s && s !== (this.profile.user.slug ?? "")) patch.slug = s;
    if (!patch.name && !patch.slug) {
      this.saving = false;
      return;
    }
    const r = await updateMe(patch);
    this.saving = false;
    if (!r.ok) {
      this.saveError = r.error ?? L("Не удалось сохранить", "Couldn't save");
      return;
    }
    this.saved = true;
    // terron 10.10: игровой ник шёл за именем аккаунта (взят при входе) —
    // сменил имя в досье, а в игре остался старый (репорт в «тз карты»).
    // Ник, совпадающий со старым именем аккаунта, едет за новым; свой
    // отдельный ник игрока не трогаем.
    if (patch.name) syncGameNickAfterRename(this.profile.user.name, patch.name);
    await this.load();
  }

  // Иконка-плюшка: маленький SVG в кружке-пергаменте (айдентика темы).
  private benefitIcon(path: string): TemplateResult {
    return html`<span
      style="flex:0 0 auto;width:38px;height:38px;display:flex;align-items:center;justify-content:center;background:var(--t-sheet,#fdfcf7);border:1px solid var(--t-line);border-radius:10px"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="var(--t-red,#a8432b)"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d=${path}></path>
      </svg>
    </span>`;
  }

  private benefitRow(
    iconPath: string,
    title: string,
    desc: string,
  ): TemplateResult {
    return html`<div
      style="display:flex;gap:12px;align-items:center;padding:8px 0"
    >
      ${this.benefitIcon(iconPath)}
      <div style="min-width:0">
        <div
          style="font-family:var(--t-display,sans-serif);font-weight:700;color:var(--t-ink);line-height:1.15"
        >
          ${title}
        </div>
        <div class="t-muted" style="font-size:12.5px;line-height:1.3">
          ${desc}
        </div>
      </div>
    </div>`;
  }

  private renderBenefits(): TemplateResult {
    // штрихи иконок (24×24): скины/ачивки/кланы/профиль/рейтинг
    const ICON = {
      // ведро-заливка (paint bucket) — «раскрась территорию»
      skin: "M19 11l-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0L19 11Z M5 2l5 5 M2.5 13.2h15 M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4Z",
      // звезда — награда/ачивка
      ach: "M12 3.5l2.6 5.6 6.1.5-4.6 4 1.4 6L12 16.9 6.1 19.6l1.4-6-4.6-4 6.1-.5L12 3.5Z",
      // флаг-пеннант — клан-тег
      clan: "M5 21V3.5 M5 4.5h12l-2.6 3.8 2.6 3.7H5",
      // человек — профиль
      profile: "M5 21a7 7 0 0 1 14 0 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
      // столбики — рейтинг/таблица
      rating: "M4 20V11 M10 20V4 M16 20v-6 M2 20h20",
    };
    return html`<div style="flex:1 1 290px;min-width:260px">
      <div
        style="font-family:var(--t-display,sans-serif);font-weight:700;font-size:14px;text-transform:uppercase;letter-spacing:.06em;color:var(--t-ink);margin-bottom:6px"
      >
        ${L("Что даёт аккаунт", "What an account gives you")}
      </div>
      ${this.benefitRow(
        ICON.skin,
        L("Скины территории", "Territory skins"),
        L("Раскрась свою землю на карте", "Paint your land on the map"),
      )}
      ${this.benefitRow(
        ICON.ach,
        L("Ачивки и награды", "Achievements & rewards"),
        L("Досье, квесты, валюты", "Dossier, quests, currencies"),
      )}
      ${this.benefitRow(
        ICON.clan,
        L("Кланы", "Clans"),
        L("Играй с друзьями под тегом", "Play with friends under a tag"),
      )}
      ${this.benefitRow(
        ICON.profile,
        L("Профиль и реплеи", "Profile & replays"),
        L("Статистика, история матчей, ник", "Stats, match history, nick"),
      )}
      ${this.benefitRow(
        ICON.rating,
        L("Рейтинг", "Rating"),
        L("Место в таблице ФФА ПВП", "Your spot in the FFA PvP ladder"),
      )}
    </div>`;
  }

  private renderLoginOptions(): TemplateResult {
    // terron 11.09: тест-режим площадки (`?embed=1&platform=…`) — SDK не поднят,
    // показываем превью платформенного экрана с описанием развилки.
    const preview = platformLoginPreview(this.renderBenefits());
    if (preview) return preview;
    if (this.compact) return this.renderLoginCard();
    return html`
      <div style="max-width:760px;margin:0 auto">
        <!-- айдентика -->
        <div style="text-align:center;margin-bottom:6px">
          <div
            style="font-family:var(--t-display,sans-serif);font-weight:700;letter-spacing:.24em;font-size:30px;color:var(--t-ink);line-height:1"
          >
            ${brandDisplay()}
          </div>
          <div class="t-muted" style="margin-top:6px">
            ${L(
              "Войди, чтобы сохранять прогресс и забрать своё.",
              "Sign in to save your progress and claim what's yours.",
            )}
          </div>
          ${(guestProgressNow()?.games ?? 0) > 0
            ? html`<div
                class="account-guest-carry"
                style="display:inline-block;margin-top:10px;padding:6px 12px;background:#f6e7b8;border:1px solid rgba(43,42,36,.25);color:var(--t-ink);font-weight:600;font-size:13px"
              >
                ${L(
                  `Матчи этого браузера (${guestProgressNow()!.games}) перенесутся в аккаунт вместе с ачивками за них`,
                  `This browser's matches (${guestProgressNow()!.games}) move to your account, with their achievements`,
                )}
              </div>`
            : ""}
        </div>

        <div
          style="display:flex;gap:18px;flex-wrap:wrap;align-items:stretch;margin-top:16px"
        >
          ${this.renderBenefits()}

          ${this.renderLoginCard()}
        </div>

        <div style="text-align:center;margin-top:16px">
          <button
            class="t-link"
            style="background:none;border:none;box-shadow:none;cursor:pointer;font-size:12px"
            @click=${() => this.handleLogout()}
          >
            ${translateText("account_modal.clear_session")}
          </button>
        </div>
      </div>
    `;
  }

  /** Человеческое название способа входа. Раньше при отсутствии email тут
   *  жёстко стояло «Discord» (наследство апстрима) — вошедший через игровую
   *  площадку видел чужой сервис вместо своего (замечание модератора 30.07). */
  private providerLabel(provider?: string | null): string {
    switch (provider) {
      case "gamepush": {
        // terron 25.08: пишем ИМЯ ПЛОЩАДКИ, а не «игровую площадку» (просьба
        // владельца: «вход через вк — так и пиши»). GamePush тут посредник, и
        // игроку он ничего не говорит. Пока SDK не поднялся, тип неизвестен —
        // тогда остаётся прежняя общая фраза.
        const type = Host.platformId();
        return type
          ? platformLabel(type)
          : L("Игровую площадку", "the game platform");
      }
      case "yandex":
        return L("Яндекс", "Yandex");
      case "vk":
        return "VK";
      case "google":
        return "Google";
      case "discord":
        return "Discord";
      default:
        return L("Неизвестно", "Unknown");
    }
  }

  // Вход ВНУТРИ ПЛОЩАДКИ: своей формы не показываем — зовём окно площадки.
  // Если площадка входа не даёт (или мы гость без её авторизации) — честно
  // пишем, что аккаунт заводится на самом сайте.
  private renderPlatformLogin(): TemplateResult {
    // Идёт вход (нашей кнопкой ИЛИ через окно площадки) — вместо кнопок
    // крутилка: молчание на 2 секунды читалось как «ничего не происходит».
    // ⚠️ Крутилка и ПОКА SDK ПОДНИМАЕТСЯ: иначе игрок видит кнопку «Войти», она
    // сама сменяется крутилкой и лишь потом аккаунтом — читается как сбой.
    if (this.loading || this.platformLoggingIn || platformLoginPending()) {
      return html`<div style="text-align:center;padding:14px 0">
        <span class="t-login-spin"></span>
        <div class="t-muted" style="margin-top:12px;font-size:13px">
          ${L("Входим…", "Signing in…")}
        </div>
      </div>`;
    }
    if (platformAlreadyAuthorized()) {
      // ⚠️ ЭТОТ ЭКРАН РИСУЕТСЯ ТОЛЬКО КОГДА НАШЕЙ СЕССИИ НЕТ (залогиненным
      // показывается renderSettings). «Площадка знает игрока, а мы нет» —
      // не повод писать «всё сохраняется» и не давать НИ ОДНОЙ кнопки (тупик,
      // репорт владельца 31.07: «жму sign in и ничего не происходит»).
      // Даём дожать вход на наш бэкенд — окно площадки уже не нужно.
      return html`
        <button
          class="t-btn"
          style="width:100%"
          ?disabled=${this.platformLoggingIn}
          @click=${() => this.handleBackendRelogin()}
        >
          ${this.platformLoggingIn
            ? L("Входим…", "Signing in…")
            : L("Войти", "Sign in")}
        </button>
        <div
          class="t-muted"
          style="font-size:11.5px;line-height:1.5;margin-top:14px;text-align:center"
        >
          ${L(
            "Площадка тебя уже знает — осталось поднять аккаунт TERRON.",
            "The platform already knows you — one tap to bring up your TERRON account.",
          )}
        </div>
      `;
    }
    // ⚠️ Через ФАСАД: у GamePush признак «мы на площадке» — это просто «мы в
    // чужом iframe», поэтому в сборке под Playgama кнопка показывалась, а вход
    // падал («Вход не удался»). Фасад знает, есть ли вход на ЭТОЙ площадке.
    // terron 20.09: главная кнопка — только где у площадки СВОЁ окно входа.
    // Где есть лишь код, она открывала пустое окно площадки, а мы вечно
    // крутили «Входим…».
    const canLogin = platformAuthAvailable() && Host.canNativeLogin();
    // Вход по коду GamePush — ВТОРАЯ КНОПКА У НАС, а не пункт в их модалке.
    // Раньше клик по «Войти» открывал промежуточный экран площадки со списком
    // способов; мы этот выбор делаем сами (просьба владельца 31.07), а SDK
    // зовём уже с готовым ответом. Кнопку показываем только если площадка
    // код принимает — иначе она бы вела в никуда.
    // Вход по коду — механика GamePush; на других площадках её нет вовсе.
    const canCode = Host.canSecretCodeLogin();
    // Имя и значок берём у площадки: «Войти через Яндекс Игры» вместо
    // обезличенного «через площадку» (просьба владельца 31.07). Незнакомая
    // площадка и момент до готовности SDK — фолбэк и в имени, и в значке.
    const pType = Host.platformId() ?? undefined;
    return html`
      ${canLogin
        ? html`<button
            class="t-btn"
            style="width:100%;display:flex;align-items:center;justify-content:center;gap:8px"
            ?disabled=${this.platformLoggingIn}
            @click=${() => this.handlePlatformLogin(false)}
          >
            ${this.platformLoggingIn
              ? L("Входим…", "Signing in…")
              : html`${platformIcon(pType, 17)}
                  <span
                    >${L("Войти через", "Sign in with")}
                    ${platformLabel(pType)}</span
                  >`}
          </button>`
        : ""}
      ${canCode
        ? html`<button
            class=${canLogin ? "t-btn ghost" : "t-btn"}
            style="width:100%;margin-top:${canLogin ? "8px" : "0"}"
            ?disabled=${this.platformLoggingIn}
            @click=${() => this.handlePlatformLogin(true)}
          >
            ${L("У меня есть код", "I have a code")}
          </button>`
        : ""}
      <div
        class="t-muted"
        style="font-size:11.5px;line-height:1.5;margin-top:${canLogin ||
        canCode
          ? "14px"
          : "0"};text-align:center"
      >
        ${canLogin
          ? L(
              "Вход выполняется средствами площадки — пароль и почту мы не спрашиваем.",
              "Signing in is handled by the platform — we never ask for your email or password.",
            )
          : L(
              "Играть можно без аккаунта: прогресс сохраняется на площадке.",
              "You can play without an account — progress is saved on the platform.",
            )}
      </div>
    `;
  }

  private async handlePlatformLogin(withSecretCode = false): Promise<void> {
    this.platformLoggingIn = true;
    try {
      // У площадок без своего окна выбора способа (Playgama) вход — один шаг;
      // у GamePush остаётся прежний путь с их модалкой и кодом.
      const ok = await Host.platformLogin(withSecretCode);
      await this.finishPlatformLogin(ok);
    } finally {
      this.platformLoggingIn = false;
    }
  }

  /**
   * ПЛОЩАДКА УЖЕ ЗНАЕТ ИГРОКА, А ВОЙТИ К НАМ ЧЕРЕЗ НЕЁ НЕЛЬЗЯ.
   *
   * ⚠️ Требование их сертификации дословно: «Are all authorization buttons
   * hidden for the logged-in player?» — у залогиненного площадкой не должно
   * торчать НИ ОДНОЙ формы входа. Раньше мы в этом случае показывали почтовый
   * вход и проваливали шаг (репорт владельца 31.08).
   * ⚠️ Почтовый вход остаётся там, где площадка игрока НЕ авторизовала — иначе
   * гость остался бы вообще без способа завести аккаунт.
   */
  private renderPlatformKnowsYou(): TemplateResult {
    return html`
      <div
        class="t-muted"
        style="font-size:12.5px;line-height:1.6;text-align:center"
      >
        ${L(
          "Ты вошёл через игровую площадку — отдельный аккаунт TERRON тут не нужен. Прогресс сохраняется на площадке.",
          "You're signed in through the game platform — no separate TERRON account needed here. Progress is saved on the platform.",
        )}
      </div>
    `;
  }

  /** Игрок УЖЕ авторизован на площадке, а нашей сессии нет — окно площадки не
   *  нужно, дожимаем только наш бэкенд (челлендж + /auth/ya). */
  private async handleBackendRelogin(): Promise<void> {
    this.platformLoggingIn = true;
    try {
      // ⚠️ 05.09 (ревью фасада): здесь НЕ Host.platformLogin() — тот у GamePush
      // открывает окно входа площадки, а игрок на площадке уже авторизован:
      // дожимаем только наш бэкенд (PlatformAuth.platformSignIn → loginToBackend).
      const ok = await platformSignIn();
      await this.finishPlatformLogin(ok);
    } finally {
      this.platformLoggingIn = false;
    }
  }

  private async finishPlatformLogin(ok: boolean): Promise<void> {
    if (!ok) {
      // Молчание при отказе = «жму и ничего не происходит» (репорт владельца
      // 31.07). Причина уже в консоли — игроку хватит честного «не вышло».
      // ⚠️ «Попробуй ещё раз» — ЛОЖЬ, когда отказала САМА ПЛОЩАДКА: пробовать
      // незачем, дело не в нас. Если причина известна — называем её (репорт
      // владельца 30.08: жмёт «Войти» и видит бессмысленное «попробуй ещё»).
      const why = Host.lastAuthFailure();
      toast(
        why ??
          L(
            "Вход не удался — попробуй ещё раз.",
            "Sign-in failed — please try again.",
          ),
        "error",
      );
      return;
    }
    toast(L("Вход выполнен", "Signed in"), "success");
    // Позывной с площадки: игрок вошёл и вправе ожидать, что игра знает его
    // имя. Свой ник НЕ перетираем — только заполняем пустой/автогенерённый.
    this.adoptPlatformName();
    invalidateUserMe();
    notifyAuthChanged(); // иначе кнопка «Войти» в шапке висит до F5
    await this.load();
    // Страница аккаунта после входа пуста (форма входа исчезла) — уводим в
    // досье, где и лежит то, ради чего входили: статистика, награды, кланы.
    window.showPage?.("page-profile");
  }

  /** Ставит имя с площадки позывным, если своего осмысленного ника ещё нет
   *  (пусто или автоген «Anon####»). Явно выбранный ник игрока не трогаем. */
  private adoptPlatformName(): void {
    const name = Host.platformName();
    if (!name) return;
    const input = document.querySelector(
      "username-input",
    ) as UsernameInput | null;
    const current = input?.getUsername()?.trim() ?? "";
    if (current && !/^Anon\d+$/i.test(current)) return;
    input?.setUsername(name);
  }

  // Чек «принимаю условия» — базово включён; гейтит отправку кода.
  private renderTerms(): TemplateResult {
    return html`<style>
        @keyframes terron-terms-nudge {
          0%, 100% { outline-color: transparent; background: transparent; }
          25%, 75% { outline-color: var(--t-red, #b3261e); background: rgba(179, 38, 30, 0.12); }
        }
        .terms-nudge { animation: terron-terms-nudge 0.5s ease-in-out 3; }
      </style>
      <label
        data-terms-row
        class=${this.termsNudge % 2 === 1 ? "terms-nudge" : ""}
        style="display:flex;gap:8px;align-items:flex-start;margin-top:12px;cursor:pointer;outline:2px solid transparent;outline-offset:3px"
      >
      <input
        type="checkbox"
        .checked=${this.acceptTerms}
        @change=${(e: Event) =>
          (this.acceptTerms = (e.target as HTMLInputElement).checked)}
        style="margin-top:2px;flex:0 0 auto;width:16px;height:16px;accent-color:var(--t-ink,#2b2a24)"
      />
      <span class="t-muted" style="font-size:12px;line-height:1.4">
        ${L("Принимаю", "I accept the")}
        <a
          href="/terms"
          data-hard-nav
          class="t-link"
          style="cursor:pointer"
          @click=${(e: Event) => openLegal(e, "terms")}
          >${L("условия соглашения", "terms")}</a
        >
        ${L("и", "and")}
        <a
          href="/privacy"
          data-hard-nav
          class="t-link"
          style="cursor:pointer"
          @click=${(e: Event) => openLegal(e, "privacy")}
          >${L("политику конфиденциальности", "privacy policy")}</a
        >.
        ${L(
          "Объектный контент и абьюз в чате запрещены — нарушителей баним.",
          "No tolerance for objectionable content or abusive behavior — offenders are banned.",
        )}
      </span>
    </label>`;
  }

  // terron 10.10: Google — ПОД почтой (решение владельца: основной вход — по
  // почте, Google — запасной). terron 07.10: только на сайте и в Android-апке
  // (GoogleSignIn.googleSignInMode). Кнопка появляется после согласия с условиями:
  // согласие активное (Apple UGC 1.2), а кнопка Google сразу заводит аккаунт.
  private renderGoogle(): TemplateResult | string {
    const mode = googleSignInMode();
    if (!mode) return "";
    const divider = html`<div
      class="t-muted"
      style="display:flex;align-items:center;gap:10px;margin:14px 0;font-size:12px"
    >
      <span style="flex:1;height:1px;background:currentColor;opacity:.3"></span>
      ${L("или", "or")}
      <span style="flex:1;height:1px;background:currentColor;opacity:.3"></span>
    </div>`;
    if (!this.acceptTerms || mode === "android") {
      return html`${divider}<button
          class="t-btn t-btn-alt"
          style="width:100%;display:flex;align-items:center;justify-content:center;gap:10px"
          ?disabled=${this.googleBusy}
          @click=${() =>
            this.acceptTerms
              ? void this.handleAndroidGoogle()
              : this.nudgeTerms()}
        >
          <span style="font-weight:700">G</span>
          ${this.googleBusy
            ? L("Входим…", "Signing in…")
            : L("Продолжить с Google", "Continue with Google")}
        </button>`;
    }
    return html`${divider}
      <div
        class="g-signin-slot"
        style="display:flex;justify-content:center;min-height:44px"
      ></div>`;
  }

  updated(): void {
    if (
      this.view === "delete" &&
      this.profile &&
      !this.delState &&
      !this.delLoading &&
      !this.delLoadFailed
    ) {
      void this.loadDeletionState();
    }
    const slot = this.querySelector<HTMLElement>(".g-signin-slot");
    if (slot && !slot.dataset.mounted) {
      slot.dataset.mounted = "1";
      void mountGoogleButton(
        slot,
        (c) => void this.handleGoogleCredential(c),
        getCurrentLang(),
      );
    }
  }

  // terron 14.10: вход через Apple — только в iOS-апке с плагином TerronAuth
  // (на сайте нет Services ID). Как у Google: кнопка ведёт ко входу только
  // после согласия с условиями, иначе подсказка.
  private appleBusy = false;
  private renderApple(): TemplateResult | string {
    const w = window as unknown as { Capacitor?: { Plugins?: { TerronAuth?: unknown } } };
    if (!w.Capacitor?.Plugins?.TerronAuth) return "";
    return html`<button
      class="t-btn"
      style="width:100%;margin-top:10px;display:flex;align-items:center;justify-content:center;gap:10px;background:#000;color:#fff;border-color:#000"
      ?disabled=${this.appleBusy}
      @click=${() =>
        this.acceptTerms
          ? void this.handleApple()
          : this.nudgeTerms()}
    >
      <svg width="16" height="19" viewBox="0 0 814 1000" fill="currentColor" aria-hidden="true">
        <path d="M788 341c-6 4-108 62-108 190 0 148 130 200 134 202-1 3-21 72-69 142-43 62-88 124-156 124s-86-40-164-40c-77 0-104 41-166 41s-106-58-156-128C46 790 0 664 0 545c0-191 124-292 246-292 65 0 119 43 160 43 39 0 100-45 174-45 28 0 129 2 196 98zM554 159c31-37 53-88 53-139 0-7-1-14-2-20-50 2-110 34-146 76-28 32-55 83-55 135 0 8 1 16 2 18 3 1 9 2 14 2 45 0 102-30 134-72z"/>
      </svg>
      ${this.appleBusy ? L("Входим…", "Signing in…") : L("Вход с Apple", "Sign in with Apple")}
    </button>`;
  }

  private async handleApple(): Promise<void> {
    const w = window as unknown as {
      Capacitor?: {
        Plugins?: {
          TerronAuth?: {
            appleSignIn(): Promise<{ status: string; identityToken?: string; error?: string }>;
          };
        };
      };
    };
    const p = w.Capacitor?.Plugins?.TerronAuth;
    if (!p) return;
    this.appleBusy = true;
    this.requestUpdate();
    try {
      const r = await p.appleSignIn();
      if (r.status === "canceled") return;
      if (r.status !== "ok" || !r.identityToken) {
        toast(L("Не удалось войти через Apple.", "Apple sign-in failed."), "error");
        return;
      }
      const res = await loginWithApple(r.identityToken);
      if (res === "ok") {
        toast(translateText("account_modal.logged_in"), "success");
        void import("./SoftNavigate").then(({ softReload }) => softReload());
      } else if (res === "linked") {
        toast(L("Apple привязан к аккаунту.", "Apple linked to your account."), "success");
      } else if (res === "elsewhere") {
        toast(
          L("Этот Apple ID уже привязан к другому аккаунту.", "This Apple ID is linked to another account."),
          "error",
        );
      } else {
        toast(L("Не удалось войти через Apple.", "Apple sign-in failed."), "error");
      }
    } finally {
      this.appleBusy = false;
      this.requestUpdate();
    }
  }

  private async handleAndroidGoogle(): Promise<void> {
    this.googleBusy = true;
    try {
      const token = await androidGoogleIdToken();
      if (token) await this.handleGoogleCredential(token);
    } finally {
      this.googleBusy = false;
    }
  }

  private async handleGoogleCredential(credential: string): Promise<void> {
    this.googleBusy = true;
    const r = await loginWithGoogle(credential);
    this.googleBusy = false;
    if (r === "ok") {
      toast(translateText("account_modal.logged_in"), "success");
      void import("./SoftNavigate").then(({ softReload }) => softReload());
    } else if (r === "linked") {
      toast(L("Google привязан к аккаунту.", "Google linked to your account."), "success");
    } else if (r === "elsewhere") {
      toast(
        L(
          "Этот Google уже привязан к другому аккаунту.",
          "This Google account is linked to another account.",
        ),
        "error",
      );
    } else {
      toast(L("Не удалось войти через Google.", "Google sign-in failed."), "error");
    }
  }

  // Шаг 1 — ввод почты. Отправляем письмо (код + ссылка), затем шаг 2.
  private renderEmailStage(): TemplateResult {
    return html`
      <div class="t-field">
        <input
          class="t-input"
          type="email"
          name="email"
          autocomplete="email"
          inputmode="email"
          .value=${this.email}
          @input=${(e: Event) =>
            (this.email = (e.target as HTMLInputElement).value)}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === "Enter") this.handleSubmit();
          }}
          placeholder=${translateText("account_modal.email_placeholder")}
        />
      </div>
      <button
        class="t-btn"
        style="width:100%"
        ?disabled=${this.sending || !this.acceptTerms}
        @click=${() => this.handleSubmit()}
      >
        ${this.sending
          ? L("Отправляем…", "Sending…")
          : L("Получить код", "Get code")}
      </button>
    `;
  }

  // Шаг 2 — письмо ушло: показываем поле кода (появляется ТОЛЬКО после отправки).
  private renderCodeStage(): TemplateResult {
    return html`
      <div
        class="t-muted"
        style="text-align:center;font-size:13px;margin-bottom:12px"
      >
        ${L("Письмо отправлено на", "Email sent to")}
        <b style="color:inherit">${this.email}</b>.<br />
        ${L(
          "Войдите по ссылке из письма (с этого устройства) — либо вбейте код ниже.",
          "Open the link from the email (on this device) — or enter the code below.",
        )}
        <button
          class="t-link"
          style="background:none;border:none;box-shadow:none;cursor:pointer;font-size:12px"
          @click=${() => {
            this.sent = false;
            this.code = "";
          }}
        >
          ${L("изменить почту", "change email")}
        </button>
      </div>
      <button
        class="t-btn ghost"
        style="width:100%;margin-bottom:10px;text-decoration:none"
        @click=${() => this.openMail()}
      >
        ${L("Открыть почту", "Open mail")} (${this.mailDomain()})
      </button>
      <div style="display:flex;gap:8px">
        <input
          class="t-input code-input"
          style="flex:1;text-align:center;letter-spacing:12px;font-family:monospace;font-size:22px"
          inputmode="numeric"
          autocomplete="one-time-code"
          name="otp"
          maxlength="4"
          autofocus
          .value=${this.code}
          @input=${(e: Event) =>
            (this.code = (e.target as HTMLInputElement).value
              .replace(/\D/g, "")
              .slice(0, 4))}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === "Enter") this.handleCodeLogin();
          }}
          placeholder="* * * *"
        />
        <button class="t-btn" @click=${() => this.handleCodeLogin()}>
          ${translateText("account_modal.login_with_code")}
        </button>
      </div>
      <div style="text-align:center;margin-top:12px;font-size:12px">
        ${this.resendIn > 0
          ? html`<span class="t-muted"
              >${L("Отправить ещё раз через", "Resend in")}
              ${this.resendIn}${L("с", "s")}</span
            >`
          : html`<button
              class="t-link"
              style="background:none;border:none;box-shadow:none;cursor:pointer;font-size:12px"
              ?disabled=${this.sending}
              @click=${() => this.handleSubmit()}
            >
              ${L("Отправить код ещё раз", "Resend code")}
            </button>`}
      </div>
    `;
  }

  // Домен из введённой почты (для подписи кнопки «Открыть почту (…)»).
  private mailDomain(): string {
    return this.email.trim().split("@")[1]?.toLowerCase() || L("почту", "mail");
  }

  // Веб-интерфейс провайдера по домену; неизвестный → просто https://<домен>.
  private openMail(): void {
    const d = this.mailDomain();
    const map: Record<string, string> = {
      "gmail.com": "https://mail.google.com/",
      "googlemail.com": "https://mail.google.com/",
      "yandex.ru": "https://mail.yandex.ru/",
      "yandex.com": "https://mail.yandex.ru/",
      "ya.ru": "https://mail.yandex.ru/",
      "mail.ru": "https://e.mail.ru/",
      "bk.ru": "https://e.mail.ru/",
      "inbox.ru": "https://e.mail.ru/",
      "list.ru": "https://e.mail.ru/",
      "internet.ru": "https://e.mail.ru/",
      "outlook.com": "https://outlook.live.com/mail/",
      "hotmail.com": "https://outlook.live.com/mail/",
      "live.com": "https://outlook.live.com/mail/",
      "msn.com": "https://outlook.live.com/mail/",
      "icloud.com": "https://www.icloud.com/mail",
      "me.com": "https://www.icloud.com/mail",
      "mac.com": "https://www.icloud.com/mail",
      "proton.me": "https://mail.proton.me/",
      "protonmail.com": "https://mail.proton.me/",
      "yahoo.com": "https://mail.yahoo.com/",
    };
    const url = map[d] ?? (d.includes(".") ? `https://${d}` : "");
    if (url) window.open(url, "_blank", "noopener");
  }

  /** Мигнуть блоком согласия и подвинуть его в зону видимости (вместо немого отказа). */
  private nudgeTerms(): void {
    // Перезапуск анимации: класс снимается на одном кадре и ставится на следующем.
    this.termsNudge = this.termsNudge % 2 === 1 ? this.termsNudge + 1 : this.termsNudge;
    requestAnimationFrame(() => {
      this.termsNudge += 1;
      (this.querySelector("[data-terms-row]") as HTMLElement | null)?.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
    });
    toast(L("Сначала отметь согласие с условиями.", "Please accept the terms first."), "info");
  }

  private async handleSubmit(): Promise<void> {
    if (!this.acceptTerms) {
      this.nudgeTerms();
      return;
    }
    const email = this.email.trim();
    if (!email) {
      toast(translateText("account_modal.enter_email_address"), "error");
      return;
    }
    this.sending = true;
    const ok = await sendMagicLink(email);
    this.sending = false;
    if (ok) {
      this.sent = true;
      this.startResendCooldown(45);
      toast(
        translateText("account_modal.recovery_email_sent", { email }),
        "success",
      );
      // фокус на поле кода после ре-рендера
      void this.updateComplete.then(() => {
        (this.querySelector(".code-input") as HTMLInputElement | null)?.focus();
      });
    } else {
      toast(
        translateText("account_modal.failed_to_send_recovery_email"),
        "error",
      );
    }
  }

  private async handleCodeLogin(): Promise<void> {
    const email = this.email.trim();
    if (!email) {
      toast(translateText("account_modal.enter_email_address"), "error");
      return;
    }
    if (!/^\d{4}$/.test(this.code.trim())) {
      toast(translateText("account_modal.code_error"), "error");
      return;
    }
    const ok = await loginWithCode(email, this.code.trim());
    if (ok) {
      toast(translateText("account_modal.logged_in"), "success");
      void import("./SoftNavigate").then(({ softReload }) => softReload());
    } else {
      toast(translateText("account_modal.code_error"), "error");
    }
  }

  private async handleLogout(): Promise<void> {
    // ТЗ (31.07): выход = «вышел сам». Без пометки автовход на старте тут же
    // возвращал в тот же аккаунт — площадка-то игрока по-прежнему знает.
    // Сперва выходим У ПЛОЩАДКИ (замечание модерации: кнопка выхода обязана
    // звать Logout в СДК), потом гасим свою сессию. Порядок важен: после
    // нашего logOut клиент уже не считает себя вошедшим и мог бы пропустить
    // вызов площадки.
    await Host.logoutPlatform(); // пометка «сам вышел» + выход у площадки
    await logOut();
    void import("./SoftNavigate").then(({ softReload }) => softReload());
  }

  private async load(): Promise<void> {
    this.loading = true;
    try {
      const p = await getMyProfile();
      this.profile = p;
      if (p) {
        this.editName = p.user.name;
        this.editSlug = p.user.slug ?? "";
      }
    } finally {
      this.loading = false;
    }
  }
}

/** Ник игры, равный прежнему имени аккаунта, заменить на новое имя. */
export function syncGameNickAfterRename(
  oldName: string | null | undefined,
  newName: string,
): void {
  const input = document.querySelector("username-input") as UsernameInput | null;
  const current = (input?.getUsername() ?? "").trim();
  const prev = (oldName ?? "").trim();
  if (!input || !newName.trim()) return;
  if (current && prev && current !== prev) return; // свой ник — не трогаем
  input.setUsername(newName.trim());
}
