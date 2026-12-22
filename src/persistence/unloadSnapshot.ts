/**
 * Synchronná záloha pri zatváraní stránky. Asynchrónny zápis do IndexedDB spustený
 * v `pagehide` prehliadač nemusí dokončiť; zápis do localStorage je synchrónny, takže
 * obnovenie stránky nestratí ani posledné sekundy hry. Pri štarte sa záloha presunie
 * do automatického uloženia a zmaže (`restoreAutosave`).
 */
const KEY = 'civilis.unloadSnapshot';

export function writeUnloadSnapshot(json: string): boolean {
  try {
    localStorage.setItem(KEY, json);
    return true;
  } catch {
    // Plné úložisko alebo súkromný režim — ostáva automatické uloženie v IndexedDB.
    return false;
  }
}

/** Vráti zálohu (ak existuje) bez zmazania — zmaže sa až po presune do automatického uloženia. */
export function peekUnloadSnapshot(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function clearUnloadSnapshot(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nedostupné úložisko — nie je čo mazať.
  }
}
