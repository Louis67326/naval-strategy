export const byId = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id}`);
  return found as T;
};

/** Small element builder. Text is always set as text, never as HTML. */
export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K, options: { class?: string; text?: string; on?: () => void; disabled?: boolean } = {},
  ...children: HTMLElement[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (options.class) e.className = options.class;
  if (options.text !== undefined) e.textContent = options.text;
  if (options.on) e.addEventListener('click', options.on);
  if (e instanceof HTMLButtonElement) { e.type = 'button'; e.disabled = options.disabled ?? false; }
  e.append(...children);
  return e;
}
