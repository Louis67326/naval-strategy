import type { Stop } from '../sim/fleet';
import type { Ship } from '../sim/ship';
import type { Result } from '../sim/trade';
import type { World } from '../sim/world';

export type Section = 'ships' | 'ports' | 'routes' | 'property' | 'companies' | 'council' | 'contracts' | 'messages';
/** A route being made or changed. */
export interface Draft { id: number | null; stops: Stop[]; detour: number | null; open: number | null }

/** What is picked on the fleet map, shared by the map and every section. */
export interface Choice {
  ship: Ship | null;
  contact: number | null;
  port: number | null;
  island: number | null;
  route: number | null;
  /** What the next tap on the map is to build. */
  siting: 'island' | 'harbour' | null;
  draft: Draft | null;
}

/** What a section can ask of the fleet map. */
export interface Desk {
  readonly world: World;
  readonly pick: Choice;
  /** Carry out an order, say how it went and show the result. */
  act(result: Result | null, ship?: Ship | null): boolean;
  /** Show the section again after a choice that changes nothing in the world. */
  redraw(): void;
  /** Go to a page of a section, from its top. */
  visit(section: Section): void;
  say(message: string): void;
  sail(ship: Ship): void;
  /** A ship was sent off: back to sea if it is the one being steered. */
  sent(ship: Ship, message: string): void;
  shop(): void;
}

/** One section of the fleet map: a list, and a page for each thing on it. */
export interface View {
  /** Heading of the page that is showing. */
  title(): string;
  /** Whether a page is open that leads back to the list. */
  deep(): boolean;
  back(): void;
  cards(query: string, sort: number): HTMLElement[];
  /** Ways to sort the list. Without any, it cannot be searched or sorted either. */
  readonly sorts?: readonly string[];
}
