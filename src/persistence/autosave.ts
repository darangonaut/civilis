import type { GameState } from '@/types';
import { AUTOSAVE_SLOT_ID } from './db';
import type { SaveService } from './saveService';
import { clearUnloadSnapshot, peekUnloadSnapshot, writeUnloadSnapshot } from './unloadSnapshot';

/**
 * Automatické uloženie zdieľajú všetky otvorené karty. Bez kontroly by karta zabudnutá
 * na pozadí pri zatvorení prepísala novší postup z inej karty. Každý zápis preto zvýši
 * revíziu v localStorage (synchrónne, viditeľné hneď vo všetkých kartách).
 *
 * Karta, ktorej od posledného zápisu niekto revíziu predbehol, smie zapisovať ďalej, len
 * ak pokračuje v tej istej hre (rovnaká `lineage`) a je v nej ďalej (vyšší deň). Samotná
 * revízia nestačí: karta skrytá ako prvá by zablokovala tú, v ktorej sa práve hrá.
 * Úmyselná akcia hráča (nová hra, načítanie, import) začne novú `lineage` a vyhrá vždy.
 */
const HEAD_KEY = 'civilis.autosaveHead';

interface Head {
  revision: number;
  lineage: number;
  day: number;
}

/** null = ešte nič nezapísané, undefined = localStorage nie je k dispozícii. */
function readHead(): Head | null | undefined {
  try {
    const json = localStorage.getItem(HEAD_KEY);
    return json === null ? null : (JSON.parse(json) as Head);
  } catch {
    return undefined;
  }
}

export class AutosaveGuard {
  private revision = 0;
  private lineage = 0;
  private claimed = false;

  /** Karta pokračuje v hre z automatického uloženia. */
  adopt(): void {
    const head = readHead();
    this.revision = head?.revision ?? 0;
    this.lineage = head?.lineage ?? 0;
    this.claimed = false;
  }

  /** Hráč úmyselne začal inú hru alebo načítal iný stav — ďalší zápis prepíše uloženie. */
  claim(): void {
    this.claimed = true;
  }

  /** Rozhodne, či smie karta zapísať postup `day`. Ak áno, vráti revíziu zápisu. */
  tryWrite(day: number): number | null {
    const head = readHead();
    // Bez localStorage nie je ako sa dohodnúť s inými kartami — správanie ako predtým.
    if (head === undefined) return 0;
    const current = head ?? { revision: 0, lineage: 0, day: -1 };
    const overtaken = current.revision > this.revision;
    if (!this.claimed && overtaken && (current.lineage !== this.lineage || current.day >= day)) {
      return null;
    }
    const revision = current.revision + 1;
    if (this.claimed) this.lineage = revision;
    this.claimed = false;
    try {
      localStorage.setItem(HEAD_KEY, JSON.stringify({ revision, lineage: this.lineage, day }));
    } catch {
      // Plné úložisko — zápis aj tak pustíme, inak by sa neukladalo vôbec.
    }
    this.revision = revision;
    return revision;
  }

  /** Je zápis s touto revíziou stále posledný (žiadna karta odvtedy nič nezapísala)? */
  isLatest(revision: number): boolean {
    const head = readHead();
    return head === undefined || head?.revision === revision;
  }
}

/** Uloží stav do automatického uloženia, ak ho karta smie prepísať. */
export async function saveAutosave(
  service: SaveService,
  guard: AutosaveGuard,
  state: GameState,
  now: string,
): Promise<boolean> {
  const revision = guard.tryWrite(state.simulation.day);
  if (revision === null) return false;
  await service.save(AUTOSAVE_SLOT_ID, state, now);
  // Starší záznam zo zatvárania stránky by mal pri štarte prednosť pred týmto novším.
  if (guard.isLatest(revision)) clearUnloadSnapshot();
  return true;
}

/** Synchronná záloha pri zatváraní stránky, ak ju karta smie prepísať. */
export function saveUnloadSnapshot(
  service: SaveService,
  guard: AutosaveGuard,
  state: GameState,
  now: string,
): boolean {
  if (guard.tryWrite(state.simulation.day) === null) return false;
  return writeUnloadSnapshot(service.exportJson(state, now));
}

/**
 * Vráti stav na obnovenie hry: zálohu zo zatvárania stránky, inak automatické uloženie.
 * Zálohu zmaže až vtedy, keď je bezpečne v automatickom uložení; poškodená záloha
 * nezablokuje automatické uloženie.
 */
export async function restoreAutosave(
  service: SaveService,
  guard: AutosaveGuard,
  now: string,
): Promise<GameState | null> {
  guard.adopt();
  const snapshot = peekUnloadSnapshot();
  if (snapshot !== null) {
    let state: GameState | null = null;
    try {
      state = service.importJson(snapshot);
    } catch (error) {
      console.error(
        'Záloha zo zatvárania stránky je poškodená, skúša sa automatické uloženie',
        error,
      );
    }
    if (state) {
      try {
        await service.save(AUTOSAVE_SLOT_ID, state, now);
        clearUnloadSnapshot();
      } catch (error) {
        console.error('Zálohu sa nepodarilo presunúť do automatického uloženia', error);
      }
      return state;
    }
  }
  return service.load(AUTOSAVE_SLOT_ID);
}
