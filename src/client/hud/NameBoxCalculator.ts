import {
  TERRON_SPAWN_RECT_HALF_H,
  TERRON_SPAWN_RECT_HALF_W,
} from "../../core/configuration/TerronTuning";
import { Cell, Game, NameViewData, Player } from "../../core/game/Game";
import { calculateBoundingBox } from "../../core/Util";

export interface Point {
  x: number;
  y: number;
}

export interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

// terron: спавн-регион теперь ПРЯМОУГОЛЬНИК-флаг (getSpawnTiles). Имя в фазе
// спавна сайзим по реальным размерам флага (а не по euclDist-диаметру 8).
const SPAWN_REGION_WIDTH = TERRON_SPAWN_RECT_HALF_W * 2 + 1;
const SPAWN_REGION_HEIGHT = TERRON_SPAWN_RECT_HALF_H * 2 + 1;

/**
 * Place a player's name during the spawn phase using their currently-selected
 * spawn tile. Tracks re-rolls immediately, since spawnTile updates the same
 * tick the player picks a new location.
 */
export function placeSpawnName(game: Game, player: Player): NameViewData {
  const spawnTile = player.spawnTile();
  if (spawnTile === undefined) {
    return { x: 0, y: 0, size: 0 };
  }
  const fontSize = calculateFontSize(
    {
      x: 0,
      y: 0,
      width: SPAWN_REGION_WIDTH,
      height: SPAWN_REGION_HEIGHT,
    },
    player.displayName(),
  );
  // terron: ник спавна — на ЦЕНТР тайла-флага (+0.5), без сдвига вверх, чтобы
  // совпадал с рамкой спавна и полем флага (раньше −fontSize/3 уводил ник вверх).
  return {
    x: game.x(spawnTile) + 0.5,
    y: game.y(spawnTile) + 0.5,
    size: fontSize,
  };
}

export function placeName(game: Game, player: Player): NameViewData {
  const boundingBox =
    player.largestClusterBoundingBox ??
    calculateBoundingBox(game, player.borderTiles());

  let scalingFactor: number;
  const width = boundingBox.max.x - boundingBox.min.x;
  const height = boundingBox.max.y - boundingBox.min.y;
  const size = Math.min(width, height);
  if (size < 25) {
    scalingFactor = 1;
  } else if (size < 50) {
    scalingFactor = 2;
  } else if (size < 100) {
    scalingFactor = 4;
  } else if (size < 250) {
    scalingFactor = 8;
  } else if (size < 500) {
    scalingFactor = 16;
  } else {
    scalingFactor = 32;
  }

  const largestRectangle = largestInscribedRect(
    game,
    player,
    boundingBox,
    scalingFactor,
  );
  largestRectangle.x = largestRectangle.x * scalingFactor;
  largestRectangle.y = largestRectangle.y * scalingFactor;
  largestRectangle.width = largestRectangle.width * scalingFactor;
  largestRectangle.height = largestRectangle.height * scalingFactor;

  let center = new Cell(
    Math.floor(
      largestRectangle.x + largestRectangle.width / 2 + boundingBox.min.x,
    ),
    Math.floor(
      largestRectangle.y + largestRectangle.height / 2 + boundingBox.min.y,
    ),
  );

  const fontSize = calculateFontSize(largestRectangle, player.displayName());
  center = new Cell(center.x, center.y - fontSize / 3);

  return {
    x: Math.ceil(center.x),
    y: Math.ceil(center.y),
    size: fontSize,
  };
}

// terron 14.10 ПАМЯТЬ: раньше на КАЖДЫЙ пересчёт ника строилась сетка
// boolean[][] (массив массивов) и на каждую её клетку — объект Cell. Профиль
// выделений реального матча: это ~19 % всего мусора симуляции (~400 МБ за две
// минуты). Под JavaScriptCore (Safari, iOS) такой мусор раздувал страницу до
// гигабайта и iOS её выгружала. Теперь сетка, высоты и стек — ОДНИ буферы на
// весь воркер, растут по необходимости. Алгоритм и порядок сравнений прежние,
// результат байт-в-байт тот же (сторож — tests/NameBoxCalculatorAlloc.test.ts).
let gridBuf = new Uint8Array(0);
let heightsBuf = new Int32Array(0);
let stackBuf = new Int32Array(0);

function largestInscribedRect(
  game: Game,
  player: Player,
  boundingBox: { min: Point; max: Point },
  scalingFactor: number,
): Rectangle {
  const minX = Math.floor(boundingBox.min.x / scalingFactor);
  const minY = Math.floor(boundingBox.min.y / scalingFactor);
  const maxX = Math.floor(boundingBox.max.x / scalingFactor);
  const maxY = Math.floor(boundingBox.max.y / scalingFactor);
  const cols = maxX - minX + 1;
  const rows = maxY - minY + 1;
  const n = cols * rows;
  if (gridBuf.length < n) gridBuf = new Uint8Array(n);
  if (heightsBuf.length < cols) heightsBuf = new Int32Array(cols);
  if (stackBuf.length < cols + 1) stackBuf = new Int32Array(cols + 1);
  const grid = gridBuf;
  // Раскладка по строкам: grid[row * cols + col] — так её и читает проход ниже.
  for (let x = minX; x <= maxX; x++) {
    const px = x * scalingFactor;
    for (let y = minY; y <= maxY; y++) {
      const py = y * scalingFactor;
      let v = 0;
      if (game.isValidCoord(px, py)) {
        const tile = game.ref(px, py);
        v =
          game.isLake(tile) ||
          game.isShore(tile) ||
          (game.isOcean(tile) && game.magnitude(tile) < 10) ||
          game.owner(tile) === player ||
          game.hasFallout(tile)
            ? 1
            : 0;
      }
      grid[(y - minY) * cols + (x - minX)] = v;
    }
  }

  const heights = heightsBuf;
  heights.fill(0, 0, cols);
  let bestX = 0;
  let bestY = 0;
  let bestW = 0;
  let bestH = 0;
  for (let row = 0; row < rows; row++) {
    const base = row * cols;
    for (let col = 0; col < cols; col++) {
      if (grid[base + col] === 1) heights[col]++;
      else heights[col] = 0;
    }
    // Наибольший прямоугольник в гистограмме этой строки (стек — тот же буфер).
    const stack = stackBuf;
    let sp = 0;
    let maxArea = 0;
    let rX = 0;
    let rW = 0;
    let rH = 0;
    for (let i = 0; i <= cols; i++) {
      const h = i === cols ? 0 : heights[i];
      while (sp > 0 && h < heights[stack[sp - 1]]) {
        const height = heights[stack[--sp]];
        const width = sp === 0 ? i : i - stack[sp - 1] - 1;
        if (height * width > maxArea) {
          maxArea = height * width;
          rX = sp === 0 ? 0 : stack[sp - 1] + 1;
          rW = width;
          rH = height;
        }
      }
      stack[sp++] = i;
    }
    if (rW * rH > bestW * bestH) {
      bestX = rX;
      bestY = row - rH + 1;
      bestW = rW;
      bestH = rH;
    }
  }
  return { x: bestX, y: bestY, width: bestW, height: bestH };
}

export function calculateFontSize(rectangle: Rectangle, name: string): number {
  // This is a simplified calculation. You might want to adjust it based on your specific font and rendering system.
  const widthConstrained = (rectangle.width / name.length) * 2;
  const heightConstrained = rectangle.height / 3;
  return Math.min(widthConstrained, heightConstrained);
}
