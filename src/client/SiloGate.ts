import { CAST_UNLOCKED_BY, Nukes, UnitType } from "../core/game/Game";
import { GameView } from "../core/game/GameView";

/**
 * terron 16.10 (бета, boom871; решение владельца: «прячь, если всё
 * недоступно; появится ульта на ядерки — включай опять»): ракетная шахта
 * нужна, только если из неё в ЭТОМ матче есть что пускать.
 *
 * Пускается из шахты всё ядерное (группа Nukes), кроме боеголовок МИРВ — их
 * рождает сам МИРВ в полёте. Обычные ракеты считаются, если не выключены в
 * лобби. Ракеты ульт (МИРВ Ядерного завода, «Реки вспять», Терраформинг) —
 * только если ульта ВЫБРАНА этим игроком: выбрал — шахта вернулась.
 * МИРВ при выключенных ультах работает как в оригинале (skipGate…) — тогда
 * он обычная ракета.
 *
 * Одно правило на все три способа строить: панель десктопа, радиал,
 * прицельное управление. Ядро шахту не запрещает — это только меню.
 */
export const SILO_WEAPONS: readonly UnitType[] = Nukes.types.filter(
  (t) => t !== UnitType.MIRVWarhead,
);

export function siloUseless(game: GameView): boolean {
  const cfg = game.config();
  const choice = game.myPlayer?.()?.ultimateChoice?.() ?? null;
  return !SILO_WEAPONS.some((t) => {
    if (cfg.isUnitDisabled(t)) return false;
    const gate = CAST_UNLOCKED_BY[t];
    if (gate === undefined) return true;
    if (cfg.isUnitDisabled(gate.building)) {
      return gate.skipGateWhenBuildingDisabled === true;
    }
    return choice === gate.building;
  });
}

/** Прятать ли пункт стройки `t` в меню (сейчас — только шахту). */
export function hiddenBuild(game: GameView, t: UnitType): boolean {
  return t === UnitType.MissileSilo && siloUseless(game);
}
