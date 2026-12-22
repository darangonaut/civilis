import { dataForPlanet, setActivePlanet } from '@/data';
import { createNewGame } from '@/engine';
import { AutosaveGuard, restoreAutosave } from '@/persistence/autosave';
import { SaveService } from '@/persistence/saveService';
import {
  PLANET_IDS,
  type ColonyState,
  type DifficultyId,
  type GameState,
  type PlanetId,
} from '@/types';
import { GameController } from './GameController';
import { createGameId } from './ids';

const params = new URLSearchParams(window.location.search);

function seedFromUrl(): number | null {
  const value = params.get('seed');
  const seed = value === null ? NaN : Number(value);
  return Number.isInteger(seed) ? seed : null;
}

/** `?planet=mars` / `?planet=proxima` založí novú hru rovno na planéte (testovanie). */
const urlPlanet: PlanetId =
  ((PLANET_IDS as readonly string[]).find((id) => id === params.get('planet')) as PlanetId) ??
  'earth';

export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

export function createFreshGame(
  seed: number = randomSeed(),
  difficulty: DifficultyId = 'normal',
  planet: PlanetId = 'earth',
  colony?: ColonyState,
): GameState {
  return createNewGame(dataForPlanet(planet), {
    seed,
    difficulty,
    colony,
    gameId: createGameId(),
    now: new Date().toISOString(),
  });
}

function applyUrlOverrides(state: GameState): GameState {
  // `?paused` spustí hru v pauze (používajú E2E testy).
  if (params.has('paused')) state.simulation.speed = 0;
  return state;
}

/** Aktuálna hra. Pri štarte ju `initializeGame` nahradí automatickým uložením, ak existuje. */
export const controller = new GameController(
  setActivePlanet(urlPlanet),
  applyUrlOverrides(createFreshGame(seedFromUrl() ?? undefined, undefined, urlPlanet)),
  setActivePlanet,
);

export const saveService = new SaveService(dataForPlanet('earth'));

/** Bráni staršej karte prepísať novší postup z inej karty v automatickom uložení. */
export const autosaveGuard = new AutosaveGuard();

export type InitResult = 'new' | 'restored' | 'restore_failed';

/**
 * Obnoví rozohranú hru z automatického uloženia, aby sa pri obnovení stránky nič nestratilo.
 * Parameter `?seed=N` alebo `?new` vždy založí novú hru.
 */
export async function initializeGame(): Promise<InitResult> {
  if (seedFromUrl() !== null || params.has('new') || params.has('planet')) {
    autosaveGuard.claim();
    return 'new';
  }
  try {
    const saved = await restoreAutosave(saveService, autosaveGuard, new Date().toISOString());
    if (!saved) return 'new';
    controller.load(applyUrlOverrides(saved));
    return 'restored';
  } catch (error) {
    console.error('Automatické uloženie sa nepodarilo načítať', error);
    return 'restore_failed';
  }
}
