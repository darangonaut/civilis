import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNewGame } from '@/engine/core/newGame';
import {
  AutosaveGuard,
  restoreAutosave,
  saveAutosave,
  saveUnloadSnapshot,
} from '@/persistence/autosave';
import { CivilisDatabase } from '@/persistence/db';
import { SaveService } from '@/persistence/saveService';
import { writeUnloadSnapshot } from '@/persistence/unloadSnapshot';
import type { GameState } from '@/types';
import { testData } from '../helpers/gameData';

const NOW = '2026-10-13T10:00:00.000Z';

/** localStorage zdieľaný kartami (Node ho nemá). */
class MemoryStorage {
  private items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

let dbCounter = 0;
let service: SaveService;
let db: CivilisDatabase;

beforeEach(() => {
  vi.stubGlobal('localStorage', new MemoryStorage());
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  db = new CivilisDatabase(`civilis-autosave-test-${++dbCounter}`);
  service = new SaveService(testData, db);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function game(gameId = 'g1'): GameState {
  return createNewGame(testData, { seed: 42, gameId, now: NOW });
}

function atDay(state: GameState, day: number): GameState {
  const copy = structuredClone(state);
  copy.simulation.day = day;
  return copy;
}

/** Karta: obnoví hru ako pri štarte stránky a pri zatvorení uloží ako `pagehide`. */
async function openTab() {
  const guard = new AutosaveGuard();
  const state = (await restoreAutosave(service, guard, NOW)) ?? game();
  return {
    guard,
    state,
    async close(day: number) {
      saveUnloadSnapshot(service, guard, atDay(state, day), NOW);
      await saveAutosave(service, guard, atDay(state, day), NOW);
    },
    async hide(day: number) {
      await saveAutosave(service, guard, atDay(state, day), NOW);
    },
  };
}

describe('automatické uloženie vo viacerých kartách', () => {
  it('staršia karta zatvorená neskôr neprepíše novší postup', async () => {
    await saveAutosave(service, new AutosaveGuard(), atDay(game(), 10), NOW);
    const older = await openTab();
    const newer = await openTab();

    await older.hide(20); // prepnutie do druhej karty
    await newer.hide(30);
    await newer.close(60);
    await older.close(20);

    const restored = await restoreAutosave(service, new AutosaveGuard(), NOW);
    expect(restored?.simulation.day).toBe(60);
    expect((await service.load('autosave'))?.simulation.day).toBe(60);
  });

  it('karta, v ktorej sa hrá, ukladá aj po tom, čo sa iná karta skryla skôr', async () => {
    await saveAutosave(service, new AutosaveGuard(), atDay(game(), 10), NOW);
    const background = await openTab();
    const active = await openTab();

    await background.hide(10);
    await active.close(45);

    expect((await restoreAutosave(service, new AutosaveGuard(), NOW))?.simulation.day).toBe(45);
  });

  it('úmyselne začatá nová hra prepíše uloženie aj s nižším dňom', async () => {
    await saveAutosave(service, new AutosaveGuard(), atDay(game(), 10), NOW);
    const other = await openTab();
    const tab = await openTab();
    await other.hide(80);

    tab.guard.claim(); // nová hra / načítanie pozície / import
    await saveAutosave(service, tab.guard, atDay(game('g2'), 0), NOW);
    // Stará hra z druhej karty už novú hru neprepíše.
    await other.close(90);

    const restored = await restoreAutosave(service, new AutosaveGuard(), NOW);
    expect(restored?.gameId).toBe('g2');
    expect(restored?.simulation.day).toBe(0);
  });

  it('novšie automatické uloženie má pri štarte prednosť pred staršou zálohou zo zatvárania', async () => {
    await saveAutosave(service, new AutosaveGuard(), atDay(game(), 10), NOW);
    const closedFirst = await openTab();
    const stillOpen = await openTab();
    await closedFirst.close(60);
    await stillOpen.hide(90);

    expect((await restoreAutosave(service, new AutosaveGuard(), NOW))?.simulation.day).toBe(90);
  });
});

describe('obnovenie po zatvorení stránky', () => {
  it('poškodená záloha zo zatvárania nezahodí automatické uloženie', async () => {
    await saveAutosave(service, new AutosaveGuard(), atDay(game(), 30), NOW);
    writeUnloadSnapshot('{"format":"civilis-save","gameState":{"poškodené":true}}');

    const restored = await restoreAutosave(service, new AutosaveGuard(), NOW);
    expect(restored?.simulation.day).toBe(30);
  });

  it('záloha zo zatvárania sa nezmaže, kým nie je v automatickom uložení', async () => {
    writeUnloadSnapshot(service.exportJson(atDay(game(), 40), NOW));
    vi.spyOn(service, 'save').mockRejectedValueOnce(new Error('QuotaExceededError'));

    const first = await restoreAutosave(service, new AutosaveGuard(), NOW);
    expect(first?.simulation.day).toBe(40);
    expect(localStorage.getItem('civilis.unloadSnapshot')).not.toBeNull();

    // Pri ďalšom štarte sa presun podarí.
    const second = await restoreAutosave(service, new AutosaveGuard(), NOW);
    expect(second?.simulation.day).toBe(40);
    expect((await service.load('autosave'))?.simulation.day).toBe(40);
    expect(localStorage.getItem('civilis.unloadSnapshot')).toBeNull();
  });
});
