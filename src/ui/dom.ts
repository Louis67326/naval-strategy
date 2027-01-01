import { ICONS, type IconName } from './icons';

export const byId = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id}`);
  return found as T;
};

/** A line drawing in the colour of the text. */
export function icon(name: IconName): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

/** Small element builder. Text is always set as text, never as HTML. */
export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K, options: { class?: string; text?: string; icon?: IconName; label?: string; on?: () => void; disabled?: boolean } = {},
  ...children: HTMLElement[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (options.class) e.className = options.class;
  if (options.text !== undefined) e.textContent = options.text;
  if (options.icon) e.prepend(icon(options.icon));
  if (options.label) e.setAttribute('aria-label', options.label);
  if (options.on) e.addEventListener('click', options.on);
  if (e instanceof HTMLButtonElement) { e.type = 'button'; e.disabled = options.disabled ?? false; }
  e.append(...children);
  return e;
}

/** A menu of choices. Calls back with the position of the one picked. */
export function choose(label: string, options: string[], selected: number, on: (index: number) => void): HTMLElement {
  const select = make('select');
  options.forEach((text, i) => {
    const option = make('option', { text });
    option.value = String(i);
    option.defaultSelected = i === selected;
    select.append(option);
  });
  select.addEventListener('change', () => { select.blur(); on(Number(select.value)); });
  return make('label', { class: 'choice', text: label }, select);
}

/** A few choices side by side, of which one holds. */
export function segments<T>(options: readonly (readonly [T, string])[], chosen: T, on: (value: T) => void, label = ''): HTMLElement {
  const box = make('div', { class: 'segments', label }, ...options.map(([value, text]) =>
    make('button', { class: value === chosen ? 'on' : '', text, on: () => on(value) })));
  box.setAttribute('role', 'group');
  [...box.children].forEach((b, i) => b.setAttribute('aria-pressed', String(options[i]![0] === chosen)));
  return box;
}

/** A line with a name on the left and a figure on the right. */
export const fact = (label: string, value: string, tone = ''): HTMLElement =>
  make('p', { class: 'fact' }, make('small', { text: label }), make('b', { class: `live${tone ? ` ${tone}` : ''}`, text: value }));

/** Whether every word looked for is in one of the texts. */
export function matches(query: string, ...texts: string[]): boolean {
  const all = texts.join(' ').toLowerCase();
  return query.toLowerCase().split(/\s+/).every((w) => all.includes(w));
}

/** Tells whether a finger is on an element, because replacing a button under it would lose the tap. */
export function watchTouch(element: HTMLElement): () => boolean {
  let down = false;
  element.addEventListener('pointerdown', () => { down = true; });
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => setTimeout(() => { down = false; }, 300));
  return () => down;
}
