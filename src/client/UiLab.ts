/**
 * terron 15.10: ЛАБОРАТОРИЯ УПРАВЛЕНИЯ `/ui` (только dev.terron.io).
 *
 * terron 15.10 вечер (владелец: «это такой же /test, тут должно быть много
 * ресурсов и всё ускорено»): по умолчанию ресурсы и скорость КАК НА ПОЛИГОНЕ
 * (∞ золото и войска, мгновенная стройка, ход ×2), но карта живая — сотни
 * племён, нации Hard, чат. Обычные деньги и скорость — `?res=normal`.
 *
 * Прямо в матче — панель (hud/UiLabPanel.ts): переключение схем на лету,
 * включая «Классику» (текущий базовый вариант), симулятор чата и подсказка,
 * как включить телефонный режим в Chrome.
 *
 * Параметры ссылки: `?ui=thumb|strip|g|flanks|fan|classic` — схема сразу;
 * `?res=normal` — обычные ресурсы и скорость (по умолчанию — как на /test);
 * `?map=Europe` — другая карта (как у /test).
 */

import { Difficulty, GameMapSize, GameMode, GameType } from "../core/game/Game";
import { UserSettings } from "../core/game/UserSettings";
import { generateID } from "../core/Util";
import { getLocalStartCosmetics } from "./Cosmetics";
import { mountUiLabPanel, unmountUiLabPanel } from "./hud/UiLabPanel";
import type { JoinLobbyEvent } from "./Main";
import {
  applyTestGroundLayout,
  setTestGroundActive,
  TEST_GROUND_CONFIG,
  testGroundMap,
} from "./TestGround";
import type { UsernameInput } from "./UsernameInput";

/** Адрес лаборатории (с учётом префикса воркера, как у /test). */
export const UI_LAB_PATH = /^\/(?:w\d+\/)?ui\/?$/;

const GAME_PATH = /^\/(?:w\d+\/)?game\/[A-Za-z0-9_-]+\/?$/;

/** Конфиг матча лаборатории — «как настоящий», правь тут. */
export const UI_LAB_CONFIG = {
  difficulty: Difficulty.Hard,
  // Как в публичном ФФА на средней карте: сотни племён — лента, ники и
  // загрузка карты такие же, как в бою.
  bots: 400,
} as const;

const LAB_FLAG = "terron_ui_lab";

/**
 * Вкладка — лаборатория (флаг переживает перезагрузку: после старта адрес
 * уже `/game/<id>`). Читают обучение (карточки новичка тут мешают) и панель.
 */
export function isUiLabActive(): boolean {
  try {
    if (sessionStorage.getItem(LAB_FLAG) !== "1") return false;
  } catch {
    return false;
  }
  const path = window.location.pathname;
  return UI_LAB_PATH.test(path) || GAME_PATH.test(path);
}

function markLab(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(LAB_FLAG, "1");
    else sessionStorage.removeItem(LAB_FLAG);
  } catch {
    /* приватный режим — панель просто не переживёт перезагрузку */
  }
}

/** Вернуть панель после перезагрузки; ушёл на другой адрес — убрать. */
export function remountUiLabPanel(): void {
  if (isUiLabActive()) {
    mountUiLabPanel();
    return;
  }
  let flagged: boolean;
  try {
    flagged = sessionStorage.getItem(LAB_FLAG) === "1";
  } catch {
    return;
  }
  if (flagged) {
    markLab(false);
    unmountUiLabPanel();
  }
}

/** Ресурсы как на /test — по умолчанию; `?res=normal` → обычные. */
export function uiLabInfiniteResources(search: string): boolean {
  return new URLSearchParams(search).get("res") !== "normal";
}

function username(): string {
  const el = document.querySelector("username-input") as UsernameInput | null;
  const u = el?.getUsername?.();
  if (u && u.trim()) return u;
  try {
    const stored = localStorage.getItem("username");
    if (stored && stored.trim()) return stored;
  } catch {
    /* ignore */
  }
  return "Лаборатория";
}

export async function launchUiLab(
  target: EventTarget = document.body,
  search: string = window.location.search,
): Promise<void> {
  markLab(true);
  // Без ?ui= берём прицельную «Под пальцем» — ради неё лаборатория и заведена.
  if (applyTestGroundLayout(search) === null) {
    const s = new UserSettings();
    if (s.aimLayout() === "classic") s.setAimLayout("thumb");
  }
  mountUiLabPanel();

  const inf = uiLabInfiniteResources(search);
  // флаг полигона даёт ×2 скорость (LocalServer) и полный список ульт
  setTestGroundActive(inf);
  const clientID = generateID();
  const gameID = generateID();
  const name = username();
  const el = document.querySelector("username-input") as UsernameInput | null;

  const detail: JoinLobbyEvent = {
    gameID,
    gameStartInfo: {
      gameID,
      players: [
        {
          clientID,
          username: name,
          clanTag: el?.getClanTag?.() ?? null,
          cosmetics: await getLocalStartCosmetics(name),
        },
      ],
      config: {
        gameMap: testGroundMap(search),
        gameMapSize: GameMapSize.Normal,
        gameType: GameType.Singleplayer,
        gameMode: GameMode.FFA,
        difficulty: UI_LAB_CONFIG.difficulty,
        bots: UI_LAB_CONFIG.bots,
        nations: "default",
        infiniteGold: inf,
        infiniteTroops: inf,
        instantBuild: inf,
        ...(inf
          ? {
              startingGold: TEST_GROUND_CONFIG.startingGold,
              spawnImmunityDuration: TEST_GROUND_CONFIG.spawnImmunityTicks,
            }
          : {}),
        devUnlockUlts: true,
        randomSpawn: false,
        donateGold: true,
        donateTroops: true,
        disabledUnits: [],
        maxTimerValue: undefined,
      },
      lobbyCreatedAt: Date.now(),
    },
    source: "singleplayer",
  };

  target.dispatchEvent(
    new CustomEvent("join-lobby", { detail, bubbles: true, composed: true }),
  );
}
