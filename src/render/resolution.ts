/**
 * Keeps the frame rate at 60 by going up and down a ladder of settings, cheapest first.
 * Plain logic with no browser calls, so it can be tested.
 */
export class Governor<T> {
  private level: number;
  private elapsed = 0;
  private frames = 0;
  private goodWindows = 0;
  /** Levels above this have already proved too slow. */
  private ceiling: number;
  private beforeDrop: { level: number; average: number; tries: number } | null = null;
  /** Frames are slow for a reason other than drawing (for example Low Power Mode). */
  private futile = false;

  constructor(private readonly levels: readonly T[], start: number) {
    this.level = Math.min(levels.length - 1, Math.max(0, start));
    this.ceiling = levels.length - 1;
  }

  get current(): T { return this.levels[this.level]!; }

  /** Feed each frame's duration in ms. Returns true when the setting changed. */
  frame(ms: number): boolean {
    if (ms > 250) { this.elapsed = 0; this.frames = 0; return false; } // tab was hidden
    this.elapsed += ms;
    this.frames++;
    if (this.elapsed < 1500) return false;
    const average = this.elapsed / this.frames;
    this.elapsed = 0;
    this.frames = 0;

    if (average > 18.5) {
      this.goodWindows = 0;
      if (this.futile) return false;
      const last = this.beforeDrop;
      // One step down may save little, but several that change nothing mean that drawing is not the problem.
      if (last && average > last.average * 0.94 && (last.tries >= 4 || this.level === 0)) {
        this.futile = true;
        this.beforeDrop = null;
        this.ceiling = last.level;
        this.level = last.level;
        return true;
      }
      if (this.level === 0) return false;
      if (!last || average <= last.average * 0.94) this.beforeDrop = { level: this.level, average, tries: 1 };
      else last.tries++;
      this.ceiling = this.level - 1;
      this.level--;
      return true;
    }
    this.beforeDrop = null;
    this.futile = false;
    if (++this.goodWindows >= 4 && this.level < this.ceiling) {
      this.goodWindows = 0;
      this.level++;
      return true;
    }
    return false;
  }
}
