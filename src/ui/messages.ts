/** Where a message leads when it is tapped. */
export interface Place { ship?: number; port?: number; contracts?: boolean }
export interface Message {
  id: number;
  /** Game time, seconds. */
  time: number;
  text: string;
  /** Stays on the screen until it has been seen. */
  important: boolean;
  seen: boolean;
  /** How often the same thing happened in a row. */
  count: number;
  at: Place | null;
}

/** The ship or harbour a message is about, going by the names in it. Ships come first, and longer names before shorter ones. */
export function placeIn(text: string, ships: readonly { id: number; name: string }[], ports: readonly { id: number; name: string }[]): Place | null {
  if (text.includes('offers you a contract')) return { contracts: true };
  const named = (list: readonly { id: number; name: string }[]): number | undefined =>
    list.filter((x) => text.includes(x.name)).sort((a, b) => b.name.length - a.name.length)[0]?.id;
  const ship = named(ships);
  if (ship !== undefined) return { ship };
  const port = named(ports);
  return port === undefined ? null : { port };
}

const MOST = 80;
/** The same message again within this many seconds is counted, not repeated. */
const SAME = 300;

/** What happened, the newest first. */
export class MessageLog {
  private list: Message[] = [];
  private nextId = 1;
  revision = 0;

  get all(): readonly Message[] { return this.list; }
  get unseen(): number { return this.list.filter((m) => !m.seen).length; }
  /** Important messages still to be seen, the oldest first. */
  get pressing(): Message[] { return this.list.filter((m) => m.important && !m.seen).reverse(); }

  /** `quiet` messages are for looking up later and do not ask for attention. */
  add(text: string, time: number, options: { important?: boolean; quiet?: boolean; at?: Place | null } = {}): Message {
    this.revision++;
    const { important = false, quiet = false, at = null } = options;
    const same = this.list.find((m) => m.text === text && time - m.time < SAME && time >= m.time);
    if (same) {
      this.list = [same, ...this.list.filter((m) => m !== same)];
      Object.assign(same, { time, count: same.count + 1, seen: same.seen && quiet, important });
      return same;
    }
    const message: Message = { id: this.nextId++, time, text, important, seen: quiet, count: 1, at };
    this.list = [message, ...this.list].slice(0, MOST);
    return message;
  }
  see(id?: number): void {
    for (const m of this.list) if ((id === undefined || m.id === id) && !m.seen) { m.seen = true; this.revision++; }
  }

  save(): string { return JSON.stringify(this.list); }
  /** Anything unreadable is left out: messages are not worth losing a game over. `now` leaves out those of another game. */
  restore(text: string | null, now: number): void {
    try {
      const list = JSON.parse(text ?? '[]') as Message[];
      this.list = list.filter((m) => typeof m.text === 'string' && typeof m.time === 'number' && m.time <= now).slice(0, MOST)
        .map((m, i) => ({ id: list.length - i, time: m.time, text: m.text, important: m.important === true, seen: m.seen === true, count: Number(m.count) || 1, at: m.at ?? null }));
    } catch { this.list = []; }
    this.nextId = this.list.reduce((a, m) => Math.max(a, m.id), 0) + 1;
    this.revision++;
  }
}
