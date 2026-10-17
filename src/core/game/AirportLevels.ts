// terron 12.10: что умеет аэропорт на своём уровне (решение владельца в бете).
// Один ответ на сим (кнопки, пуск дрона, десант) и ИИ наций — иначе кнопка
// горела бы там, где запуск молча не случится. Числа — TerronTuning.
import {
  airportLevelLandsTroops,
  airportLevelLaunchesDrones,
} from "../configuration/TerronTuning";
import { Unit, UnitType } from "./Game";

function ready(a: Unit): boolean {
  return a.isActive() && !a.isUnderConstruction() && !a.isMarkedForDeletion();
}

/** Достроенный аэропорт, который умеет пускать дронов (кулдаун не учитывается). */
export function airportLaunchesDrones(a: Unit): boolean {
  return (
    ready(a) &&
    airportLevelLaunchesDrones(
      a.level(),
      a.owner().hasUltimate(UnitType.DroneSwarm),
    )
  );
}

/** Достроенный аэропорт, который умеет отправлять десант. */
export function airportLandsTroops(a: Unit): boolean {
  return ready(a) && airportLevelLandsTroops(a.level());
}
