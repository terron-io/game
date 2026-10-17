// terron 14.10: КАНАЛЫ ЛЕНТЫ «как в WoW» (ТЗ владельца 13.10, BACKLOG «Из беты 12–14.10»).
//
// Было: пять фиксированных чипов-фильтров (Чат/Бой/Ядерки/Союзы/Золото), каждый
// просто прятал свою категорию из ОДНОЙ ленты. Стало: вкладки-каналы. Канал =
// имя + иконка + набор категорий сообщений, игрок сам раскладывает категории по
// каналам, добавляет свои и удаляет лишние. Активен один канал — лента
// показывает только его категории; на остальных вкладках загорается точка,
// когда туда пришло новое.
//
// Модуль чистый (без DOM/Lit) — его крутят тесты; рисует EventsDisplay.

import { MessageCategory } from "../core/game/Game";

export interface FeedChannel {
  id: string;
  name: string;
  /** id иконки из UiIcon (единый набор Tabler outline). */
  icon: string;
  cats: MessageCategory[];
}

/** Категории в порядке показа в редакторе: [категория, иконка, ru, en]. */
export const FEED_CATEGORIES: ReadonlyArray<
  readonly [MessageCategory, string, string, string]
> = [
  [MessageCategory.CHAT, "message", "Чат", "Chat"],
  [MessageCategory.ATTACK, "swords", "Бой", "Battle"],
  [MessageCategory.NUKE, "radioactive", "Ядерки", "Nukes"],
  [MessageCategory.ALLIANCE, "handshake", "Союзы", "Alliances"],
  [MessageCategory.TRADE, "coins", "Золото", "Gold"],
];

const ALL_CATS = FEED_CATEGORIES.map(([c]) => c);

/** Иконки, из которых игрок выбирает значок канала (все — из одного набора). */
export const CHANNEL_ICONS: readonly string[] = [
  "world",
  "message",
  "swords",
  "radioactive",
  "handshake",
  "coins",
  "shield",
  "flag",
  "trophy",
  "skull",
  "bolt",
  "anchor",
  "user",
  "eye",
];

export const MAX_CHANNELS = 8;
export const CHANNEL_NAME_MAX = 16;

/** Каналы по умолчанию. Имена — пары ru/en: язык выбирается при показе. */
export const DEFAULT_CHANNELS: ReadonlyArray<
  FeedChannel & { en: string }
> = [
  { id: "all", name: "Всё", en: "All", icon: "world", cats: ALL_CATS },
  {
    id: "battle",
    name: "Бой",
    en: "Battle",
    icon: "swords",
    cats: [MessageCategory.ATTACK, MessageCategory.NUKE],
  },
  {
    id: "chat",
    name: "Чат",
    en: "Chat",
    icon: "message",
    cats: [MessageCategory.CHAT],
  },
  {
    id: "diplo",
    name: "Союзы",
    en: "Allies",
    icon: "handshake",
    cats: [MessageCategory.ALLIANCE],
  },
  {
    id: "gold",
    name: "Золото",
    en: "Gold",
    icon: "coins",
    cats: [MessageCategory.TRADE],
  },
];

/**
 * Каналы по умолчанию. Имя пустое = «имя по умолчанию на языке интерфейса»:
 * язык ещё не известен, когда лента создаётся (конструктор раньше словаря), и
 * вписанное сейчас имя застряло бы не на том языке. См. channelLabel.
 */
export function defaultChannels(): FeedChannel[] {
  return DEFAULT_CHANNELS.map((c) => ({
    id: c.id,
    name: "",
    icon: c.icon,
    cats: [...c.cats],
  }));
}

/** Подпись канала: своё имя игрока или имя по умолчанию на языке интерфейса. */
export function channelLabel(ch: FeedChannel, lang: "ru" | "en"): string {
  if (ch.name !== "") return ch.name;
  const d = DEFAULT_CHANNELS.find((c) => c.id === ch.id);
  if (!d) return "?";
  return lang === "ru" ? d.name : d.en;
}

/**
 * Разобрать сохранённое. Всё кривое выбрасываем по одному полю, а не целиком:
 * игрок, настроивший каналы, не должен терять их из-за одной битой записи.
 * Пусто/мусор → каналы по умолчанию. `legacyHidden` — старые скрытые
 * категории (чипы до 14.10): применяются к каналу «Всё», чтобы лента после
 * обновления показывала то же, что игрок видел вчера.
 */
export function parseChannels(
  raw: string | null,
  legacyHidden: readonly MessageCategory[] = [],
): FeedChannel[] {
  let list: FeedChannel[] = [];
  try {
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    if (Array.isArray(v)) {
      const ids = new Set<string>();
      for (const it of v as Record<string, unknown>[]) {
        if (!it || typeof it !== "object") continue;
        const id = typeof it.id === "string" ? it.id.slice(0, 24) : "";
        if (id === "" || ids.has(id)) continue;
        const name =
          typeof it.name === "string" ? it.name.slice(0, CHANNEL_NAME_MAX) : "";
        const icon =
          typeof it.icon === "string" && CHANNEL_ICONS.includes(it.icon)
            ? it.icon
            : "message";
        const cats = Array.isArray(it.cats)
          ? ALL_CATS.filter((c) => (it.cats as unknown[]).includes(c))
          : [];
        ids.add(id);
        list.push({ id, name: name.trim(), icon, cats });
        if (list.length >= MAX_CHANNELS) break;
      }
    }
  } catch {
    list = [];
  }
  if (list.length > 0) return list;
  const defs = defaultChannels();
  if (legacyHidden.length > 0) {
    defs[0].cats = defs[0].cats.filter((c) => !legacyHidden.includes(c));
  }
  return defs;
}

/** Показывает ли канал сообщение этой категории. */
export function channelShows(ch: FeedChannel, cat: MessageCategory): boolean {
  return ch.cats.includes(cat);
}

/** Новый канал со свободным id. */
export function newChannel(
  existing: readonly FeedChannel[],
  lang: "ru" | "en",
): FeedChannel {
  let n = existing.length + 1;
  const ids = new Set(existing.map((c) => c.id));
  while (ids.has(`c${n}`)) n++;
  return {
    id: `c${n}`,
    name: lang === "ru" ? `Канал ${n}` : `Channel ${n}`,
    icon: "flag",
    cats: [MessageCategory.CHAT],
  };
}
