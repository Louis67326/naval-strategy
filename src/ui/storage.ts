const KEY = 'naval-strategy-save';

/** Browser storage can be full, blocked or wiped; the game must carry on regardless. */
export const readSave = (): string | null => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const writeSave = (text: string): boolean => {
  try { localStorage.setItem(KEY, text); return true; } catch { return false; }
};
export const clearSave = (): void => { try { localStorage.removeItem(KEY); } catch { /* nothing stored */ } };

export function downloadSave(text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `naval-strategy-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const pickSaveFile = (): Promise<string | null> => new Promise((resolve) => {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) void file.text().then(resolve, () => resolve(null)); else resolve(null);
  });
  input.addEventListener('cancel', () => resolve(null));
  input.click();
});
