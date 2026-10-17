// terron 15.10 ПАМЯТЬ: свой порт ARC4-генератора из seedrandom 3.0.5 (тот же
// поток чисел бит-в-бит — сторож tests/PseudoRandomArc4.test.ts сверяет с
// библиотекой). У библиотеки и состояние, и промежуточные 48-битные числа
// живут в замыканиях: каждое число выходило наружу «коробкой» в куче, а
// nextInt зовут на каждый захваченный тайл — ~20 МБ мусора за 1200 ходов.
// Здесь всё считается в одном методе на типизированном массиве.
const ARC4_WIDTH = 256;
const ARC4_MASK = 255;
const ARC4_START_DENOM = Math.pow(256, 6);
const ARC4_SIGNIFICANCE = Math.pow(2, 52);
const ARC4_OVERFLOW = ARC4_SIGNIFICANCE * 2;

class Arc4 {
  private readonly s = new Uint8Array(ARC4_WIDTH);
  private i = 0;
  private j = 0;

  constructor(seed: string) {
    // mixkey(flatten(seed)) из seedrandom: строковый сид смешивается в ключ.
    const key: number[] = [];
    let smear = 0;
    for (let j = 0; j < seed.length; j++) {
      const k = ARC4_MASK & j;
      smear ^= (key[k] ?? 0) * 19;
      key[k] = ARC4_MASK & (smear + seed.charCodeAt(j));
    }
    let keylen = key.length;
    if (keylen === 0) {
      key.push(0);
      keylen = 1;
    }
    const s = this.s;
    for (let i = 0; i < ARC4_WIDTH; i++) s[i] = i;
    let j = 0;
    for (let i = 0; i < ARC4_WIDTH; i++) {
      const t = s[i];
      j = ARC4_MASK & (j + key[i % keylen] + t);
      s[i] = s[j];
      s[j] = t;
    }
    // seedrandom сразу выбрасывает первые 256 байт потока (RC4-drop[256]).
    for (let n = 0; n < ARC4_WIDTH; n++) this.byte();
  }

  private byte(): number {
    const s = this.s;
    const i = (this.i = ARC4_MASK & (this.i + 1));
    const t = s[i];
    const j = (this.j = ARC4_MASK & (this.j + t));
    const sj = s[j];
    s[i] = sj;
    s[j] = t;
    return s[ARC4_MASK & (sj + t)];
  }

  double(): number {
    let n = 0;
    for (let c = 0; c < 6; c++) n = n * ARC4_WIDTH + this.byte();
    let d = ARC4_START_DENOM;
    let x = 0;
    while (n < ARC4_SIGNIFICANCE) {
      n = (n + x) * ARC4_WIDTH;
      d *= ARC4_WIDTH;
      x = this.byte();
    }
    while (n >= ARC4_OVERFLOW) {
      n /= 2;
      d /= 2;
      x >>>= 1;
    }
    return (n + x) / d;
  }
}

export class PseudoRandom {
  private readonly arc4: Arc4;

  private static readonly POW36_8 = Math.pow(36, 8); // Pre-compute 36^8

  constructor(seed: number) {
    this.arc4 = new Arc4(String(seed));
  }

  // Generates the next pseudorandom number between 0 and 1.
  next(): number {
    return this.arc4.double();
  }

  // Generates a random integer between min (inclusive) and max (exclusive).
  nextInt(min: number, max: number): number {
    const lo = Math.floor(min);
    const hi = Math.floor(max);
    return Math.floor(this.arc4.double() * (hi - lo)) + lo;
  }

  // Generates a random float between min (inclusive) and max (exclusive).
  nextFloat(min: number, max: number): number {
    return this.arc4.double() * (max - min) + min;
  }

  // Generates a random ID (8 characters, alphanumeric).
  nextID(): string {
    return Math.floor(this.arc4.double() * PseudoRandom.POW36_8)
      .toString(36)
      .padStart(8, "0");
  }

  // Selects a random element from an array.
  randElement<T>(arr: T[]): T {
    if (arr.length === 0) {
      throw new Error("array must not be empty");
    }
    return arr[this.nextInt(0, arr.length)];
  }

  // Selects a random element from a set.
  randFromSet<T>(set: Set<T>): T {
    const size = set.size;
    if (size === 0) {
      throw new Error("set must not be empty");
    }

    const index = this.nextInt(0, size);
    let i = 0;
    for (const item of set) {
      if (i === index) {
        return item;
      }
      i++;
    }

    // This should never happen
    throw new Error("Unexpected error selecting element from set");
  }

  // Returns true with probability 1/odds.
  chance(odds: number): boolean {
    return this.nextInt(0, odds) === 0;
  }

  // Returns a shuffled copy of the array using Fisher-Yates algorithm.
  shuffleArray<T>(array: T[]): T[] {
    const result = [...array];
    for (let i = result.length - 1; i > 0; i--) {
      const j = this.nextInt(0, i + 1);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
}
