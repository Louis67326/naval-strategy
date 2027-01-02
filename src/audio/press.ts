import { SOUNDS, record, versionsOf, type SoundName } from './recipes';

export interface Pressed { name: SoundName; data: Float32Array<ArrayBuffer> }

// Runs beside the game, so that making the sounds never holds up the picture. Those needed first come first.
const FIRST: readonly SoundName[] = ['click', 'sea', 'wind', 'bowWave', 'engineLarge', 'engineSmall', 'engineTurbine', 'coins', 'harbour', 'horn'];
const press = (name: SoundName, version: number): void => {
  const data = record(name, version);
  (self as unknown as { postMessage(m: Pressed, move: Transferable[]): void }).postMessage({ name, data }, [data.buffer]);
};
const order = [...FIRST, ...SOUNDS.filter((s) => !FIRST.includes(s))];
for (const name of order) press(name, 0);
for (const name of order) for (let v = 1; v < versionsOf(name); v++) press(name, v);
