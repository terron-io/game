import { html, LitElement } from "lit";
import { customElement, state } from "lit/decorators.js";
import Countries from "resources/countries.json" with { type: "json" };
import { assetUrl } from "../../../core/AssetUrls";
import { EventBus } from "../../../core/EventBus";
import {
  AllPlayers,
  PlayerActions,
  PlayerProfile,
  PlayerType,
  Relation,
} from "../../../core/game/Game";
import { TileRef } from "../../../core/game/GameMap";
import { GameView, PlayerView } from "../../../core/game/GameView";
import { Emoji, flattenedEmojiTable } from "../../../core/Util";
import { customAvatarUrl, defaultAvatar } from "../../Avatar";
import { fetchMyClans, type ClanMine } from "../../ClanApi";
import { bracketPair } from "../../ClanTerm";
import { actionButton } from "../../components/ui/ActionButton";
import "../../components/ui/Divider";
import { uiIcon } from "../../components/ui/UiIcon";
import { Controller } from "../../Controller";
import { countryName } from "../../CountryNames";
import {
  CloseViewEvent,
  MouseUpEvent,
  SwapRocketDirectionEvent,
} from "../../InputHandler";
import { accountSlugForClient } from "../../MatchAccounts";
import { toast } from "../../Toast";
import {
  SendAllianceRequestIntentEvent,
  SendBreakAllianceIntentEvent,
  SendClanInviteIntentEvent,
  SendEmbargoAllIntentEvent,
  SendEmbargoIntentEvent,
  SendEmojiIntentEvent,
  SendFriendRequestIntentEvent,
  SendTargetPlayerIntentEvent,
} from "../../Transport";
import { UIState } from "../../UIState";
import {
  L,
  renderDuration,
  renderNumber,
  renderTroops,
  translateText,
} from "../../Utils";
import { TSM_STYLE } from "../SettingsUi";
import { ChatModal } from "./ChatModal";
import { donateOffByMode, donateOffText } from "./DonateGate";
import { EmojiTable } from "./EmojiTable";
import "./PlayerModerationModal";
import "./SendResourceModal";
const allianceIcon = assetUrl("images/AllianceIconWhite.svg");
const chatIcon = assetUrl("images/ChatIconWhite.svg");
const donateGoldIcon = assetUrl("images/DonateGoldIconWhite.svg");
const donateTroopIcon = assetUrl("images/DonateTroopIconWhite.svg");
const emojiIcon = assetUrl("images/EmojiIconWhite.svg");
const shieldIcon = assetUrl("images/ShieldIconWhite.svg");
const stopTradingIcon = assetUrl("images/StopIconWhite.png");
const targetIcon = assetUrl("images/TargetIconWhite.svg");
const startTradingIcon = assetUrl("images/TradingIconWhite.png");
const traitorIcon = assetUrl("images/TraitorIconLightRed.svg");
const breakAllianceIcon = assetUrl("images/TraitorIconWhite.svg");

/**
 * terron 16.10: панель игрока в виде главной (лист, чернила, квадрат, жёсткая
 * тень) — поверх общего TSM_STYLE окон настроек. Все селекторы под `.pp-root`,
 * чтобы не задеть вложенные send-resource-modal / player-moderation-modal
 * (у них свой тёмный вид). Кнопки действий рисует общий actionButton с
 * Tailwind-классами варианта — перекрашиваем их здесь по классу цвета.
 */
const PP_STYLE = html`<style>
  .tsm-overlay.tsm-root.pp-root {
    z-index: 10001;
    overflow: auto;
    background: rgba(43, 42, 36, 0.18);
    pointer-events: auto;
  }
  .pp-root .pp-panel {
    max-width: 400px;
    max-height: min(90vh, calc(100vh - 32px - env(safe-area-inset-bottom)));
  }
  .pp-root .pp-panel.pp-traitor {
    border-color: var(--t-red);
    animation: ppTraitorPulse 2.4s ease-in-out infinite;
  }
  @keyframes ppTraitorPulse {
    0%,
    100% {
      box-shadow:
        3px 3px 0 0 rgba(168, 67, 43, 0.35),
        0 0 0 1px rgba(168, 67, 43, 0.35);
    }
    50% {
      box-shadow:
        3px 3px 0 0 rgba(168, 67, 43, 0.55),
        0 0 0 3px rgba(168, 67, 43, 0.45);
    }
  }
  .pp-root .pp-head {
    align-items: flex-start;
    gap: 10px;
    padding: 14px 12px 10px 16px;
  }
  .pp-root .pp-ident {
    flex: 1 1 auto;
    min-width: 0;
  }
  .pp-root .pp-close {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: center;
    margin: -4px -2px 0 0;
  }
  .pp-root .pp-body {
    border-top: 1px solid var(--t-line);
    padding: 8px 16px 14px;
    gap: 8px;
    font: 400 14px/1.4 var(--t-body);
    color: var(--t-ink);
  }
  .pp-root .pp-body > ui-divider > div,
  .pp-root .pp-actions ui-divider > div {
    background: var(--t-line);
  }
  /* identity */
  .pp-root .pp-ident > div:first-child {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .pp-root .pp-avatar,
  .pp-root .pp-flag {
    width: 40px;
    height: 40px;
    object-fit: cover;
    border: 1px solid var(--t-ink);
    box-shadow: var(--t-shadow-sm);
    background: var(--t-parchment);
  }
  .pp-root .pp-name {
    margin: 0;
    font: 600 20px/1.15 var(--t-display);
    letter-spacing: 0.01em;
    color: var(--t-ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pp-root .pp-chip,
  .pp-root .pp-rel,
  .pp-root .pp-traitor-badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 8px;
    font: 500 11px/1 var(--t-display);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    border: 1px solid currentColor;
    background: var(--t-parchment);
  }
  .pp-root .pp-chip-nation {
    color: #3d3f9a;
  }
  .pp-root .pp-chip-bot {
    color: #6b3d8f;
  }
  .pp-root .pp-chip-player {
    color: var(--t-ink-soft);
  }
  .pp-root .pp-rel,
  .pp-root .pp-traitor-badge {
    margin-top: 6px;
    font-size: 12px;
  }
  .pp-root .pp-rel-hostile {
    color: var(--t-red);
    background: rgba(168, 67, 43, 0.08);
  }
  .pp-root .pp-rel-distrust {
    color: #9a5a1c;
    background: rgba(154, 90, 28, 0.08);
  }
  .pp-root .pp-rel-friendly {
    color: var(--t-green);
    background: rgba(63, 122, 74, 0.08);
  }
  .pp-root .pp-rel-neutral {
    color: var(--t-ink-soft);
  }
  .pp-root .pp-traitor-badge {
    color: var(--t-red);
    background: rgba(168, 67, 43, 0.08);
  }
  .pp-root .pp-traitor-badge img {
    filter: saturate(1.6) brightness(0.7);
  }
  .pp-root .pp-dot {
    width: 4px;
    height: 4px;
    margin: 0 2px;
    background: var(--t-red);
  }
  .pp-root .pp-traitor-time {
    font: 600 12px/1 var(--t-mono);
    letter-spacing: 0;
    white-space: nowrap;
  }
  /* resources */
  .pp-root .pp-res {
    display: flex;
    gap: 8px;
  }
  .pp-root .pp-res-cell {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 7px 10px;
    border: 1px solid var(--t-ink);
    background: var(--t-parchment);
    box-shadow: var(--t-shadow-sm);
  }
  .pp-root .pp-res-ic {
    display: inline-flex;
    flex: 0 0 auto;
    color: var(--t-ink);
  }
  .pp-root .pp-res-val {
    font: 600 14px/1 var(--t-mono);
    font-variant-numeric: tabular-nums;
    color: var(--t-ink);
  }
  .pp-root .pp-res-lbl {
    font: 500 11px/1 var(--t-display);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--t-ink-soft);
    white-space: nowrap;
  }
  .pp-root .pp-rocket {
    justify-content: space-between;
    border: 1px solid var(--t-ink);
    background: var(--t-parchment);
    box-shadow: var(--t-shadow-sm);
  }
  /* stats */
  .pp-root .pp-stat {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .pp-root .pp-stat-lbl {
    display: flex;
    align-items: center;
    gap: 8px;
    font: 500 14px/1.3 var(--t-body);
    color: var(--t-ink);
  }
  .pp-root .pp-stat-val {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    font: 600 13px/1 var(--t-mono);
    color: var(--t-ink);
    text-align: right;
  }
  .pp-root .pp-val-ok {
    color: var(--t-green);
  }
  .pp-root .pp-val-warn {
    color: #9a5a1c;
  }
  .pp-root .pp-exp {
    padding: 3px 7px;
    border: 1px solid currentColor;
    background: var(--t-parchment);
  }
  .pp-root .pp-exp-none {
    color: var(--t-ink);
  }
  .pp-root .pp-exp-red {
    color: var(--t-red);
  }
  .pp-root .pp-exp-yellow {
    color: #9a5a1c;
  }
  .pp-root .pp-exp-green {
    color: var(--t-green);
  }
  /* alliances */
  .pp-root .pp-all-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 6px;
  }
  .pp-root .pp-all-title {
    font: 500 11px/1 var(--t-mono);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--t-ink-soft);
  }
  .pp-root .pp-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 22px;
    height: 20px;
    padding: 0 6px;
    font: 600 12px/1 var(--t-mono);
    color: var(--t-parchment);
    background: var(--t-ink);
  }
  .pp-root .pp-all-box {
    width: 100%;
    min-width: 0;
    border: 1px solid var(--t-line);
    background: var(--t-parchment);
  }
  .pp-root .pp-all-list {
    max-height: 120px;
    overflow-y: auto;
    padding: 8px;
    margin: 0;
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .pp-root .pp-all-none {
    padding: 0 4px;
    color: var(--t-ink-soft);
    font-size: 13px;
  }
  .pp-root .pp-ally {
    max-width: 100%;
    display: inline-flex;
    align-items: center;
    padding: 3px 8px;
    font: 500 13px/1.3 var(--t-body);
    color: var(--t-ink);
    border: 1px solid var(--t-ink-soft);
    background: var(--t-sheet);
  }
  .pp-root .pp-ally span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* actions (кнопки из общего actionButton) */
  .pp-root .pp-actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .pp-root .pp-actions .grid {
    gap: 6px;
  }
  .pp-root .pp-actions button[type="button"] {
    gap: 4px;
    padding: 8px 4px;
    color: var(--t-ink);
    border: 1px solid var(--t-ink);
    border-radius: 0;
    background: var(--t-parchment);
    box-shadow: var(--t-shadow-sm);
  }
  .pp-root .pp-actions button[type="button"]:hover {
    background: rgba(43, 42, 36, 0.06);
  }
  .pp-root .pp-actions button[type="button"]:active {
    box-shadow: none;
    transform: translate(1px, 1px);
  }
  .pp-root .pp-actions button[type="button"]:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .pp-root .pp-actions button[type="button"] img {
    filter: invert(1) brightness(0.25);
  }
  .pp-root .pp-actions button[type="button"] span {
    font: 500 12px/1.15 var(--t-display);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    text-align: center;
    white-space: normal;
  }
  .pp-root .pp-actions button[class*="text-red-400"] {
    color: var(--t-red);
    border-color: var(--t-red);
  }
  .pp-root .pp-actions button[class*="text-red-400"]:hover {
    background: rgba(168, 67, 43, 0.08);
  }
  .pp-root .pp-actions button[class*="text-emerald-400"] {
    color: var(--t-green);
    border-color: var(--t-green);
  }
  .pp-root .pp-actions button[class*="text-emerald-400"]:hover {
    background: rgba(63, 122, 74, 0.08);
  }
  .pp-root .pp-actions button[class*="f59e0b"] {
    color: #8a5a10;
    border-color: #8a5a10;
  }
  .pp-root .pp-actions button[class*="f59e0b"]:hover {
    background: rgba(138, 90, 16, 0.08);
  }
  .pp-root .pp-actions button[class*="text-indigo-400"] {
    color: #3d3f9a;
    border-color: #3d3f9a;
  }
  .pp-root .pp-actions button[class*="text-indigo-400"]:hover {
    background: rgba(61, 63, 154, 0.08);
  }
  .pp-root .pp-actions button[class*="38bdf8"] {
    color: #1f6f93;
    border-color: #1f6f93;
  }
  .pp-root .pp-actions button[class*="38bdf8"]:hover {
    background: rgba(31, 111, 147, 0.08);
  }
  .pp-root .pp-clan-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 4px;
  }
  .pp-root .pp-clan-opt {
    width: 100%;
    text-align: left;
    padding: 8px 10px;
    font: 500 13px/1.3 var(--t-body);
    color: var(--t-ink);
    border: 1px solid var(--t-line);
    background: var(--t-parchment);
  }
  .pp-root .pp-clan-opt:hover {
    border-color: var(--t-ink);
    background: rgba(43, 42, 36, 0.05);
  }
</style>`;

@customElement("player-panel")
export class PlayerPanel extends LitElement implements Controller {
  public g: GameView;
  public eventBus: EventBus;
  public emojiTable: EmojiTable;
  public uiState: UIState;

  private actions: PlayerActions | null = null;
  private tile: TileRef | null = null;
  private _profileForPlayerId: number | null = null;
  private kickedPlayerIDs = new Set<string>();

  @state() private sendTarget: PlayerView | null = null;
  @state() private sendMode: "troops" | "gold" | "none" = "none";
  @state() public isVisible: boolean = false;
  @state() private allianceExpiryText: string | null = null;
  @state() private allianceExpirySeconds: number | null = null;
  @state() private otherProfile: PlayerProfile | null = null;
  @state() private suppressNextHide: boolean = false;
  @state() private moderationTarget: PlayerView | null = null;
  @state() private playerRole: string | null = null;
  // terron: in-game приглашение в клан (кланы, где я ЛИДЕР).
  @state() private myLeaderClans: ClanMine[] = [];
  @state() private showInviteMenu = false;
  private clansLoaded = false;

  setRole(role: string | null): void {
    this.playerRole = role;
  }

  private get isAdminRole(): boolean {
    return this.playerRole === "admin" || this.playerRole === "root";
  }

  private ctModal: ChatModal;

  createRenderRoot() {
    return this;
  }

  initEventBus(eventBus: EventBus) {
    this.eventBus = eventBus;
    eventBus.on(CloseViewEvent, (e) => {
      if (this.isVisible) {
        this.hide();
      }
    });
    eventBus.on(SwapRocketDirectionEvent, (event) => {
      this.uiState.rocketDirectionUp = event.rocketDirectionUp;
      this.requestUpdate();
    });
  }
  init() {
    this.eventBus.on(MouseUpEvent, () => {
      if (this.suppressNextHide) {
        this.suppressNextHide = false;
        return;
      }
      this.hide();
    });

    this.ctModal = document.querySelector("chat-modal") as ChatModal;
    if (!this.ctModal) {
      console.warn("ChatModal element not found in DOM");
    }
  }

  async tick() {
    if (this.isVisible && this.tile) {
      const owner = this.g.owner(this.tile);
      if (owner && owner.isPlayer()) {
        const pv = owner as PlayerView;
        const id = pv.id();
        // fetch only if we don't have it or the player changed
        if (this._profileForPlayerId !== Number(id)) {
          this.otherProfile = await pv.profile();
          this._profileForPlayerId = Number(id);
        }
      }

      // Refresh actions & alliance expiry
      const myPlayer = this.g.myPlayer();
      if (myPlayer !== null && myPlayer.isAlive()) {
        this.actions = await myPlayer.actions(this.tile, null);
        if (this.actions?.interaction?.allianceInfo?.expiresAt !== undefined) {
          const expiresAt = this.actions.interaction.allianceInfo.expiresAt;
          const remainingTicks = expiresAt - this.g.ticks();
          const remainingSeconds = Math.max(0, Math.floor(remainingTicks / 10)); // 10 ticks per second

          if (remainingTicks > 0) {
            this.allianceExpirySeconds = remainingSeconds;
            this.allianceExpiryText = renderDuration(remainingSeconds);
          } else {
            this.allianceExpirySeconds = null;
            this.allianceExpiryText = null;
          }
        } else {
          this.allianceExpirySeconds = null;
          this.allianceExpiryText = null;
        }
        this.requestUpdate();
      }
    }
  }

  public show(actions: PlayerActions, tile: TileRef) {
    // terron: туман войны — досье игрока по закрытому тайлу не открываем
    // (иначе клик в черноту = разведка троп/золота).
    if (!this.g.isTileVisibleUnderFog(tile)) {
      toast(
        L(
          "Территория скрыта туманом войны",
          "This area is hidden by fog of war",
        ),
        "info",
      );
      return;
    }
    this.actions = actions;
    this.tile = tile;
    this.moderationTarget = null;
    this.isVisible = true;
    this.requestUpdate();
  }

  public openSendGoldModal(
    actions: PlayerActions,
    tile: TileRef,
    target: PlayerView,
  ) {
    this.suppressNextHide = true;
    this.actions = actions;
    this.tile = tile;
    this.sendTarget = target;
    this.sendMode = "gold";
    this.moderationTarget = null;
    this.isVisible = true;
    this.requestUpdate();
  }

  public hide() {
    this.isVisible = false;
    this.sendMode = "none";
    this.sendTarget = null;
    this.moderationTarget = null;
    this.requestUpdate();
  }

  private handleClose(e: Event) {
    e.stopPropagation();
    this.hide();
  }

  private handleAllianceClick(
    e: Event,
    myPlayer: PlayerView,
    other: PlayerView,
  ) {
    e.stopPropagation();
    this.eventBus.emit(new SendAllianceRequestIntentEvent(myPlayer, other));
    this.hide();
  }

  private handleBreakAllianceClick(
    e: Event,
    myPlayer: PlayerView,
    other: PlayerView,
  ) {
    e.stopPropagation();
    this.eventBus.emit(new SendBreakAllianceIntentEvent(myPlayer, other));
    this.hide();
  }

  private openSendTroops(target: PlayerView) {
    this.suppressNextHide = true;
    this.sendTarget = target;
    this.sendMode = "troops";
  }

  private openSendGold(target: PlayerView) {
    this.suppressNextHide = true;
    this.sendTarget = target;
    this.sendMode = "gold";
  }

  private handleDonateTroopClick(
    e: Event,
    myPlayer: PlayerView,
    other: PlayerView,
  ) {
    e.stopPropagation();
    this.openSendTroops(other);
  }

  private handleDonateGoldClick(
    e: Event,
    myPlayer: PlayerView,
    other: PlayerView,
  ) {
    e.stopPropagation();
    this.openSendGold(other);
  }

  private closeSend = () => {
    this.sendTarget = null;
    this.sendMode = "none";
  };

  private confirmSend = (
    e: CustomEvent<{ amount: number; closePanel?: boolean }>,
  ) => {
    this.closeSend();
    if (e.detail?.closePanel) this.hide();
  };

  private handleEmbargoClick(
    e: Event,
    myPlayer: PlayerView,
    other: PlayerView,
  ) {
    e.stopPropagation();
    this.eventBus.emit(new SendEmbargoIntentEvent(other, "start"));
    this.hide();
  }

  private handleStopEmbargoClick(
    e: Event,
    myPlayer: PlayerView,
    other: PlayerView,
  ) {
    e.stopPropagation();
    this.eventBus.emit(new SendEmbargoIntentEvent(other, "stop"));
    this.hide();
  }

  private onStopTradingAllClick(e: Event) {
    e.stopPropagation();
    this.eventBus.emit(new SendEmbargoAllIntentEvent("start"));
  }

  private onStartTradingAllClick(e: Event) {
    e.stopPropagation();
    this.eventBus.emit(new SendEmbargoAllIntentEvent("stop"));
  }

  private handleEmojiClick(e: Event, myPlayer: PlayerView, other: PlayerView) {
    e.stopPropagation();
    this.emojiTable.showTable((emoji: string) => {
      if (myPlayer === other) {
        this.eventBus.emit(
          new SendEmojiIntentEvent(
            AllPlayers,
            flattenedEmojiTable.indexOf(emoji as Emoji),
          ),
        );
      } else {
        this.eventBus.emit(
          new SendEmojiIntentEvent(
            other,
            flattenedEmojiTable.indexOf(emoji as Emoji),
          ),
        );
      }
      this.emojiTable.hideTable();
      this.hide();
    });
  }

  private handleChat(e: Event, sender: PlayerView, other: PlayerView) {
    e.stopPropagation();

    if (!this.ctModal) {
      console.warn("ChatModal element not found in DOM");
      return;
    }

    this.ctModal.open(sender, other);
    this.hide();
  }

  private handleTargetClick(e: Event, other: PlayerView) {
    e.stopPropagation();
    this.eventBus.emit(new SendTargetPlayerIntentEvent(other.id()));
    this.hide();
  }

  private openModeration(e: MouseEvent, other: PlayerView) {
    e.stopPropagation();
    this.suppressNextHide = true;
    this.moderationTarget = other;
  }

  private closeModeration = () => {
    this.moderationTarget = null;
  };

  private handleModerationKicked = (e: CustomEvent<{ playerId?: string }>) => {
    const playerId = e.detail?.playerId;
    if (playerId) this.kickedPlayerIDs.add(String(playerId));
    this.closeModeration();
    this.hide();
  };

  private handleToggleRocketDirection(e: Event) {
    e.stopPropagation();
    const next = !this.uiState.rocketDirectionUp;
    this.eventBus.emit(new SwapRocketDirectionEvent(next));
  }

  private identityChipProps(type: PlayerType) {
    switch (type) {
      case PlayerType.Nation:
        return {
          labelKey: "player_type.nation",
          classes: "pp-chip-nation",
          icon: "building",
        };
      case PlayerType.Bot:
        return {
          labelKey: "player_type.bot",
          classes: "pp-chip-bot",
          icon: "swords",
        };
      case PlayerType.Human:
      default:
        return {
          labelKey: "player_type.player",
          classes: "pp-chip-player",
          icon: "user",
        };
    }
  }

  private getRelationClass(relation: Relation): string {
    const base = "pp-rel";

    switch (relation) {
      case Relation.Hostile:
        return `${base} pp-rel-hostile`;
      case Relation.Distrustful:
        return `${base} pp-rel-distrust`;
      case Relation.Friendly:
        return `${base} pp-rel-friendly`;
      case Relation.Neutral:
      default:
        return `${base} pp-rel-neutral`;
    }
  }

  private getRelationName(relation: Relation): string {
    switch (relation) {
      case Relation.Hostile:
        return translateText("relation.hostile");
      case Relation.Distrustful:
        return translateText("relation.distrustful");
      case Relation.Friendly:
        return translateText("relation.friendly");
      case Relation.Neutral:
      default:
        return translateText("relation.neutral");
    }
  }

  private getExpiryColorClass(seconds: number | null): string {
    if (seconds === null) return "pp-exp-none"; // Default color

    if (seconds <= 30) return "pp-exp-red"; // Last 30 seconds: Red
    if (seconds <= 60) return "pp-exp-yellow"; // Last 60 seconds: Yellow
    return "pp-exp-green"; // More than 60 seconds: Green
  }

  private getTraitorRemainingSeconds(player: PlayerView): number | null {
    const ticksLeft = player.getTraitorRemainingTicks();
    if (!player.isTraitor() || ticksLeft <= 0) return null;
    return Math.ceil(ticksLeft / 10); // 10 ticks = 1 second
  }

  private renderTraitorBadge(other: PlayerView) {
    if (!other.isTraitor()) return html``;

    const secs = this.getTraitorRemainingSeconds(other);
    const label = secs !== null ? renderDuration(secs) : null;
    const dotCls =
      secs !== null ? `pp-dot ${secs <= 10 ? "animate-pulse" : ""}` : "";

    return html`
      <div class="mt-1" role="status" aria-live="polite" aria-atomic="true">
        <span
          class="pp-traitor-badge"
          title=${translateText("player_panel.traitor")}
        >
          <img src=${traitorIcon} alt="" aria-hidden="true" class="size-4.5" />
          <span>${translateText("player_panel.traitor")}</span>
          ${label
            ? html`<span class=${dotCls}></span>
                <span class="pp-traitor-time"> ${label} </span>`
            : ""}
        </span>
      </div>
    `;
  }

  private renderModeration(
    my: PlayerView,
    other: PlayerView,
    isAdmin: boolean,
  ) {
    if (!my.isLobbyCreator() && !isAdmin) return html``;
    const moderationTitle = translateText("player_panel.moderation");

    return html`
      <ui-divider></ui-divider>
      <div class="grid auto-cols-fr grid-flow-col gap-1">
        ${actionButton({
          onClick: (e: MouseEvent) => this.openModeration(e, other),
          icon: shieldIcon,
          iconAlt: "Moderation",
          title: moderationTitle,
          label: moderationTitle,
          type: "red",
        })}
      </div>
    `;
  }

  // terron: «Пригласить в клан» — список моих кланов (где я лидер) → инвайт по
  // clientID цели (гейм-сервер резолвит persistentID). Аноним → pending до входа.
  private async toggleInviteMenu() {
    if (!this.clansLoaded) {
      const mine = (await fetchMyClans()) ?? [];
      this.myLeaderClans = mine.filter((c) => c.role === "leader");
      this.clansLoaded = true;
    }
    if (this.myLeaderClans.length === 0) {
      toast(
        L("У вас нет кланов, где вы лидер.", "You don't lead any clans."),
        "info",
      );
      return;
    }
    this.showInviteMenu = !this.showInviteMenu;
  }

  private sendClanInvite(other: PlayerView, tag: string) {
    const target = other.clientID();
    if (!target) return;
    this.eventBus.emit(new SendClanInviteIntentEvent(target, tag));
    this.showInviteMenu = false;
    toast(L("Приглашение отправлено", "Invitation sent"), "success");
  }

  // terron: заявка в друзья из большой панели (результат/уведомление придут от
  // гейм-сервера тостом + строкой в чат-ленте, как в мини-меню).
  private sendFriendRequest(other: PlayerView) {
    const target = other.clientID();
    if (!target) return;
    this.eventBus.emit(new SendFriendRequestIntentEvent(target));
    toast(L("Запрос в друзья отправлен", "Friend request sent"), "success");
  }

  private renderFriendRequest(my: PlayerView, other: PlayerView) {
    if (other.type() !== PlayerType.Human) return html``;
    if (!other.clientID() || other === my) return html``;
    return html`
      <ui-divider></ui-divider>
      <div class="grid auto-cols-fr grid-flow-col gap-1">
        ${actionButton({
          onClick: () => this.sendFriendRequest(other),
          icon: allianceIcon,
          iconAlt: "Add friend",
          title: translateText("player_panel.add_friend"),
          label: translateText("player_panel.add_friend"),
          type: "green",
        })}
      </div>
    `;
  }

  private renderClanInvite(my: PlayerView, other: PlayerView) {
    if (other.type() !== PlayerType.Human) return html``;
    if (!other.clientID() || other === my) return html``;
    return html`
      <ui-divider></ui-divider>
      <div class="grid auto-cols-fr grid-flow-col gap-1">
        ${actionButton({
          onClick: () => void this.toggleInviteMenu(),
          icon: allianceIcon,
          iconAlt: "Invite to clan",
          title: translateText("player_panel.invite_clan"),
          label: translateText("player_panel.invite_clan"),
          type: "sky",
        })}
      </div>
      ${this.showInviteMenu
        ? html`<div class="pp-clan-list">
            ${this.myLeaderClans.map((c) => {
              const b = bracketPair(c.bracket);
              return html`<button
                class="pp-clan-opt"
                @click=${() => this.sendClanInvite(other, c.tag)}
              >
                ${b.l}${c.tag}${b.r} ${c.name}
              </button>`;
            })}
          </div>`
        : ""}
    `;
  }

  private renderRelationPillIfNation(other: PlayerView, my: PlayerView) {
    if (other.type() !== PlayerType.Nation) return html``;
    if (other.isTraitor()) return html``;
    if (my?.isAlliedWith && my.isAlliedWith(other)) return html``;
    if (!this.otherProfile || !my) return html``;

    const relation =
      this.otherProfile.relations?.[my.smallID()] ?? Relation.Neutral;
    const cls = this.getRelationClass(relation);
    const name = this.getRelationName(relation);

    return html`
      <div class="mt-1">
        <span class=${cls}>${name}</span>
      </div>
    `;
  }

  // terron: аватарка игрока в панели. Размер как у флага (40px) — панель узкая,
  // крупнее будет спорить с ником. Только ЛЮДЯМ: у наций/племён свой чип типа,
  // портрет там смотрелся бы как чужой аккаунт.
  //
  // Кастомную картинку берём по хэндлу аккаунта из стартовой информации матча
  // (MatchAccounts). Есть ли она у игрока, клиент в матче не знает, поэтому
  // ставим ссылку сразу, а на 404/ошибку падаем на базовый портрет по seed —
  // тот самый, что видит каждый новый игрок.
  private renderAvatar(other: PlayerView) {
    if (other.type() !== PlayerType.Human) return "";
    const seed = other.clientID() ?? other.name();
    const fallback = defaultAvatar(seed, 64);
    const slug = accountSlugForClient(other.clientID());
    const src = slug ? customAvatarUrl(slug) : fallback;
    return html`<img
      src=${src}
      alt=""
      class="pp-avatar"
      @error=${(e: Event) => {
        const img = e.target as HTMLImageElement;
        if (img.src !== fallback) img.src = fallback;
      }}
    />`;
  }

  private renderIdentityRow(other: PlayerView, my: PlayerView) {
    const flagCode = other.cosmetics.flag;
    const country =
      typeof flagCode === "string"
        ? Countries.find((c) => c.code === flagCode)
        : undefined;

    const chip =
      other.type() === PlayerType.Human
        ? null
        : this.identityChipProps(other.type());

    return html`
      <div class="flex items-center gap-2.5 flex-wrap">
        ${this.renderAvatar(other)}
        ${country && typeof flagCode === "string"
          ? html`<img
              src=${assetUrl(`flags/${encodeURIComponent(flagCode)}.svg`)}
              alt=${country ? countryName(country) : "Flag"}
              class="pp-flag"
              @error=${(e: Event) => {
                (e.target as HTMLImageElement).style.display = "none";
              }}
            />`
          : ""}

        <div class="flex-1 min-w-0">
          <h2 class="pp-name" title=${other.displayName()}>
            ${other.displayName()}
          </h2>
        </div>
        ${chip
          ? html`<span
              class=${`pp-chip ${chip.classes}`}
              role="status"
              aria-label=${translateText(chip.labelKey)}
              title=${translateText(chip.labelKey)}
            >
              <span aria-hidden="true" class="leading-none inline-flex"
                >${uiIcon(chip.icon, 13)}</span
              >
              <span>${translateText(chip.labelKey)}</span>
            </span>`
          : html``}
      </div>
      ${this.renderTraitorBadge(other)}
      ${this.renderRelationPillIfNation(other, my)}
    `;
  }

  private renderResources(other: PlayerView) {
    return html`
      <div class="pp-res">
        <div class="pp-res-cell">
          <span class="pp-res-ic">${uiIcon("coins", 14)}</span>
          <span translate="no" class="pp-res-val">
            ${this.g.statsHiddenFor(other)
              ? "???"
              : renderNumber(other.gold() || 0)}
          </span>
          <span class="pp-res-lbl"> ${translateText("player_panel.gold")}</span>
        </div>

        <div class="pp-res-cell">
          <span class="pp-res-ic">${uiIcon("shield", 14)}</span>
          <span translate="no" class="pp-res-val">
            ${this.g.statsHiddenFor(other)
              ? "???"
              : renderTroops(other.troops() || 0)}
          </span>
          <span class="pp-res-lbl">
            ${translateText("player_panel.troops")}</span
          >
        </div>
      </div>
    `;
  }

  private renderRocketDirectionToggle() {
    return html`
      <ui-divider></ui-divider>
      <button
        class="tsm-row pp-rocket"
        @click=${(e: Event) => this.handleToggleRocketDirection(e)}
      >
        <div class="tsm-txt">
          <div class="tsm-lbl">
            ${translateText("player_panel.flip_rocket_trajectory")}
          </div>
          <div class="tsm-desc" translate="no">
            ${this.uiState.rocketDirectionUp
              ? translateText("player_panel.arc_up")
              : translateText("player_panel.arc_down")}
          </div>
        </div>
        <span class="pp-res-ic" aria-hidden="true"
          >${uiIcon("shuffle", 18)}</span
        >
      </button>
    `;
  }

  private renderStats(other: PlayerView, my: PlayerView) {
    return html`
      <!-- Betrayals -->
      <div class="pp-stat">
        <div class="pp-stat-lbl">
          <span aria-hidden="true" class="pp-res-ic"
            >${uiIcon("alert", 15)}</span
          >
          <span>${translateText("player_panel.betrayals")}</span>
        </div>
        <div class="pp-stat-val">${other.betrayals()}</div>
      </div>

      <!-- Trading / Embargo -->
      <div class="pp-stat">
        <div class="pp-stat-lbl">
          <span aria-hidden="true" class="pp-res-ic"
            >${uiIcon("anchor", 15)}</span
          >
          <span>${translateText("player_panel.trading")}</span>
        </div>
        <div class="pp-stat-val">
          ${other.hasEmbargoAgainst(my)
            ? html`<span class="pp-val-warn"
                >${translateText("player_panel.stopped")}</span
              >`
            : html`<span class="pp-val-ok"
                >${translateText("player_panel.active")}</span
              >`}
        </div>
      </div>
    `;
  }

  private renderAlliances(other: PlayerView) {
    const allies = other.allies();

    const nameCollator = new Intl.Collator(undefined, { sensitivity: "base" });
    const alliesSorted = [...allies].sort((a, b) =>
      nameCollator.compare(a.displayName(), b.displayName()),
    );

    return html`
      <div class="select-none">
        <div class="pp-all-head">
          <div id="alliances-title" class="pp-all-title">
            ${translateText("player_panel.alliances")}
          </div>
          <span aria-labelledby="alliances-title" class="pp-count">
            ${allies.length}
          </span>
        </div>

        <div class="pp-all-box">
          <ul
            class="pp-all-list"
            role="list"
            aria-labelledby="alliances-title"
            translate="no"
          >
            ${alliesSorted.length === 0
              ? html`<li class="pp-all-none">
                  ${translateText("common.none")}
                </li>`
              : alliesSorted.map(
                  (p) =>
                    html`<li class="pp-ally" title=${p.displayName()}>
                      <span class="truncate">${p.displayName()}</span>
                    </li>`,
                )}
          </ul>
        </div>
      </div>
    `;
  }

  private renderAllianceExpiry() {
    if (this.allianceExpiryText === null) return html``;
    return html`
      <div class="pp-stat">
        <div class="pp-stat-lbl">
          ${translateText("player_panel.alliance_time_remaining")}
        </div>
        <div class="pp-stat-val">
          <span
            class="pp-exp ${this.getExpiryColorClass(
              this.allianceExpirySeconds,
            )}"
            >${this.allianceExpiryText}</span
          >
        </div>
      </div>
    `;
  }

  private explainDonateOff(): void {
    toast(donateOffText(), "info");
  }

  private renderActions(my: PlayerView, other: PlayerView) {
    const myPlayer = this.g.myPlayer();
    const canDonateGold = this.actions?.interaction?.canDonateGold;
    const canDonateTroops = this.actions?.interaction?.canDonateTroops;
    // terron 22.08: кнопка доната союзнику-человеку в FFA не исчезает молча —
    // показываем приглушённой, клик объясняет причину (см. DonateGate).
    // Кулдаун и «не союзник» по-прежнему прячут кнопку: там объяснять нечего.
    const goldOffByMode = donateOffByMode(this.g, my, other, "gold");
    const troopsOffByMode = donateOffByMode(this.g, my, other, "troops");
    const canSendAllianceRequest =
      this.actions?.interaction?.canSendAllianceRequest;
    const canSendEmoji =
      other === myPlayer
        ? this.actions?.canSendEmojiAllPlayers
        : this.actions?.interaction?.canSendEmoji;
    const canBreakAlliance = this.actions?.interaction?.canBreakAlliance;
    const canTarget = this.actions?.interaction?.canTarget;
    const canEmbargo = this.actions?.interaction?.canEmbargo;

    return html`
      <div class="pp-actions">
        <div class="grid auto-cols-fr grid-flow-col gap-1">
          ${actionButton({
            onClick: (e: MouseEvent) => this.handleChat(e, my, other),
            icon: chatIcon,
            iconAlt: "Chat",
            title: translateText("player_panel.chat"),
            label: translateText("player_panel.chat"),
          })}
          ${canSendEmoji
            ? actionButton({
                onClick: (e: MouseEvent) => this.handleEmojiClick(e, my, other),
                icon: emojiIcon,
                iconAlt: "Emoji",
                title: translateText("player_panel.emotes"),
                label: translateText("player_panel.emotes"),
                type: "normal",
              })
            : ""}
          ${canTarget
            ? actionButton({
                onClick: (e: MouseEvent) => this.handleTargetClick(e, other),
                icon: targetIcon,
                iconAlt: "Target",
                title: translateText("player_panel.target"),
                label: translateText("player_panel.target"),
                type: "normal",
              })
            : ""}
          ${canDonateTroops
            ? actionButton({
                onClick: (e: MouseEvent) =>
                  this.handleDonateTroopClick(e, my, other),
                icon: donateTroopIcon,
                iconAlt: "Troops",
                title: translateText("player_panel.send_troops"),
                label: translateText("player_panel.troops"),
                type: "normal",
              })
            : troopsOffByMode
              ? html`<div class="opacity-50">
                  ${actionButton({
                    onClick: () => this.explainDonateOff(),
                    icon: donateTroopIcon,
                    iconAlt: "Troops",
                    title: donateOffText(),
                    label: translateText("player_panel.troops"),
                    type: "normal",
                  })}
                </div>`
              : ""}
          ${canDonateGold
            ? actionButton({
                onClick: (e: MouseEvent) =>
                  this.handleDonateGoldClick(e, my, other),
                icon: donateGoldIcon,
                iconAlt: "Gold",
                title: translateText("player_panel.send_gold"),
                label: translateText("player_panel.gold"),
                type: "normal",
              })
            : goldOffByMode
              ? html`<div class="opacity-50">
                  ${actionButton({
                    onClick: () => this.explainDonateOff(),
                    icon: donateGoldIcon,
                    iconAlt: "Gold",
                    title: donateOffText(),
                    label: translateText("player_panel.gold"),
                    type: "normal",
                  })}
                </div>`
              : ""}
        </div>
        <ui-divider></ui-divider>
        ${other === my
          ? html``
          : html`
              <div class="grid auto-cols-fr grid-flow-col gap-1">
                ${canEmbargo
                  ? actionButton({
                      onClick: (e: MouseEvent) =>
                        this.handleEmbargoClick(e, my, other),
                      icon: stopTradingIcon,
                      iconAlt: "Stop Trading",
                      title: translateText("player_panel.stop_trade"),
                      label: translateText("player_panel.stop_trade"),
                      type: "yellow",
                    })
                  : actionButton({
                      onClick: (e: MouseEvent) =>
                        this.handleStopEmbargoClick(e, my, other),
                      icon: startTradingIcon,
                      iconAlt: "Start Trading",
                      title: translateText("player_panel.start_trade"),
                      label: translateText("player_panel.start_trade"),
                      type: "green",
                    })}
                ${canBreakAlliance
                  ? actionButton({
                      onClick: (e: MouseEvent) =>
                        this.handleBreakAllianceClick(e, my, other),
                      icon: breakAllianceIcon,
                      iconAlt: "Break Alliance",
                      title: translateText("player_panel.break_alliance"),
                      label: translateText("player_panel.break_alliance"),
                      type: "red",
                    })
                  : ""}
                ${canSendAllianceRequest
                  ? actionButton({
                      onClick: (e: MouseEvent) =>
                        this.handleAllianceClick(e, my, other),
                      icon: allianceIcon,
                      iconAlt: "Alliance",
                      title: translateText("player_panel.send_alliance"),
                      label: translateText("player_panel.send_alliance"),
                      type: "indigo",
                    })
                  : ""}
              </div>
            `}
        ${other === my
          ? html`<div class="grid auto-cols-fr grid-flow-col gap-1">
              ${actionButton({
                onClick: (e: MouseEvent) => this.onStopTradingAllClick(e),
                icon: stopTradingIcon,
                iconAlt: "Stop Trading With All",
                title: !this.actions?.canEmbargoAll
                  ? `${translateText("player_panel.stop_trade_all")} - ${translateText("cooldown")}`
                  : translateText("player_panel.stop_trade_all"),
                label: !this.actions?.canEmbargoAll
                  ? `${translateText("player_panel.stop_trade_all")} ⏳`
                  : translateText("player_panel.stop_trade_all"),
                type: "yellow",
                disabled: !this.actions?.canEmbargoAll,
              })}
              ${actionButton({
                onClick: (e: MouseEvent) => this.onStartTradingAllClick(e),
                icon: startTradingIcon,
                iconAlt: "Start Trading With All",
                title: !this.actions?.canEmbargoAll
                  ? `${translateText("player_panel.start_trade_all")} - ${translateText("cooldown")}`
                  : translateText("player_panel.start_trade_all"),
                label: !this.actions?.canEmbargoAll
                  ? `${translateText("player_panel.start_trade_all")} ⏳`
                  : translateText("player_panel.start_trade_all"),
                type: "green",
                disabled: !this.actions?.canEmbargoAll,
              })}
            </div>`
          : ""}
        ${this.renderFriendRequest(my, other)}
        ${this.renderClanInvite(my, other)}
        ${this.renderModeration(my, other, this.isAdminRole)}
      </div>
    `;
  }

  render() {
    if (!this.isVisible) return html``;

    const my = this.g.myPlayer();
    if (!my) return html``;
    if (!this.tile) return html``;

    const owner = this.g.owner(this.tile);
    if (!owner || !owner.isPlayer()) {
      this.hide();
      console.warn("Tile is not owned by a player");
      return html``;
    }
    const other = owner as PlayerView;
    const myGoldNum = my.gold();
    const myTroopsNum = Number(my.troops());

    return html`
      ${TSM_STYLE} ${PP_STYLE}

      <div
        class="tsm-overlay tsm-root pp-root"
        @contextmenu=${(e: MouseEvent) => e.preventDefault()}
        @wheel=${(e: MouseEvent) => e.stopPropagation()}
        @click=${() => this.hide()}
      >
        <div
          class=${`tsm-panel pp-panel ${other.isTraitor() ? "pp-traitor" : ""}`}
          @click=${(e: MouseEvent) => e.stopPropagation()}
        >
          <div class="tsm-head pp-head">
            <!-- Identity (flag, name, type, traitor, relation) -->
            <div class="pp-ident">${this.renderIdentityRow(other, my)}</div>
            <button
              @click=${this.handleClose}
              class="tsm-close pp-close"
              aria-label=${translateText("common.close") || "Close"}
              title=${translateText("common.close") || "Close"}
            >
              ${uiIcon("x", 18)}
            </button>
          </div>

          <div class="tsm-body pp-body">
            ${this.sendTarget
              ? html`
                  <send-resource-modal
                    .open=${this.sendMode !== "none"}
                    .mode=${this.sendMode}
                    .total=${this.sendMode === "troops"
                      ? myTroopsNum
                      : myGoldNum}
                    .uiState=${this.uiState}
                    .myPlayer=${my}
                    .target=${this.sendTarget}
                    .gameView=${this.g}
                    .eventBus=${this.eventBus}
                    .format=${this.sendMode === "troops"
                      ? renderTroops
                      : renderNumber}
                    @confirm=${this.confirmSend}
                    @close=${this.closeSend}
                  ></send-resource-modal>
                `
              : ""}
            ${this.moderationTarget
              ? html`
                  <player-moderation-modal
                    .open=${true}
                    .myPlayer=${my}
                    .target=${this.moderationTarget}
                    .eventBus=${this.eventBus}
                    .isAdmin=${this.isAdminRole}
                    .alreadyKicked=${this.kickedPlayerIDs.has(
                      String(this.moderationTarget.id()),
                    )}
                    @close=${this.closeModeration}
                    @kicked=${this.handleModerationKicked}
                  ></player-moderation-modal>
                `
              : ""}

            <ui-divider></ui-divider>

            <!-- Resources -->
            ${this.renderResources(other)}

            <!-- Rocket direction toggle -->
            ${other === my ? this.renderRocketDirectionToggle() : ""}

            <ui-divider></ui-divider>

            <!-- Stats: betrayals / trading -->
            ${this.renderStats(other, my)}

            <ui-divider></ui-divider>

            <!-- Alliances list -->
            ${this.renderAlliances(other)}

            <!-- Alliance time remaining -->
            ${this.renderAllianceExpiry()}

            <ui-divider></ui-divider>

            <!-- Actions -->
            ${this.renderActions(my, other)}
          </div>
        </div>
      </div>
    `;
  }
}
