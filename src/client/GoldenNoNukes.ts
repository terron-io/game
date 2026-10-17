import { UnitType } from "../core/game/Game";
import { GameConfig } from "../core/Schemas";

/**
 * terron 06.10 (решение владельца): ЗОЛОТОЙ БЕЗ ЯДЕРОК — каждый час на слоте
 * :30. Запрос беты (Gg 05.10): «танки, бункеры, самолёты — всё сносится
 * ядерками, уберите их в золоте хотя бы через раз». По расписанию, а не
 * случайно: игрок знает заранее, когда такой матч.
 *
 * Вариант задаёт ВРЕМЯ СЛОТА, как у вечернего алмазного. Правило живёт только в
 * конфиге лобби (`disabledUnits`) — ядро не тронуто, ядерки гасит обычный гейт
 * `isUnitDisabled` (и у людей, и у наций, и у честных ботов).
 *
 * Модуль общий: сервер (плейлист, мастер) собирает по нему лобби, витрина
 * подписывает вкладку. Две копии правила разъехались бы.
 */

/** Минута часа, на которую падает золотой без ядерок. */
export const TERRON_GOLDEN_NO_NUKES_MINUTE = 30;

/**
 * Что выключено. Обычные ядерки и МИРВ; «Ядерный удар» Терраформинга — та же
 * воронка; «Ядерный завод» — ульта, у которой без МИРВ нет смысла. Ракеты,
 * меняющие рельеф (Реки вспять, Затопление, Насыпь), остаются: они не взрывают.
 */
export const GOLDEN_NO_NUKES_UNITS: readonly UnitType[] = [
  UnitType.AtomBomb,
  UnitType.HydrogenBomb,
  UnitType.MIRV,
  UnitType.BlastNuke,
  UnitType.NuclearFactory,
];

/** Слот золотого без ядерок? Минута одинакова в UTC и по Москве. */
export function goldenNoNukesAt(slotMs: number): boolean {
  return new Date(slotMs).getUTCMinutes() === TERRON_GOLDEN_NO_NUKES_MINUTE;
}

/** Лобби собрано как «без ядерок»? Признак — выключенная атомная. */
export function isNoNukesConfig(
  config: Pick<GameConfig, "disabledUnits"> | undefined,
): boolean {
  return config?.disabledUnits?.includes(UnitType.AtomBomb) === true;
}
