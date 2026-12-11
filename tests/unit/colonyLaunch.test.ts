import { beforeEach, describe, expect, it, vi } from 'vitest';

// launchColony pracuje s app singletonmi (controller, IndexedDB, UI) — tie nahradíme.
const mocks = vi.hoisted(() => ({
  slots: [] as { id: string }[],
  saveToSlot: vi.fn(async () => true),
  startColonyGame: vi.fn(),
}));

vi.mock('@/app/game', () => ({
  controller: {
    state: {
      difficulty: 'normal',
      city: { name: 'Civilis' },
      colony: { generation: 1, legacyIds: [], history: [] },
    },
  },
  createFreshGame: vi.fn(() => ({})),
  randomSeed: () => 1,
  saveService: { list: async () => mocks.slots },
}));
vi.mock('@/app/saving', () => ({
  saveToSlot: mocks.saveToSlot,
  startColonyGame: mocks.startColonyGame,
}));
vi.mock('@/app/i18n', () => ({ t: (key: string) => key }));
vi.mock('@/data', () => ({ gameData: { legacies: [{ id: 'legacy-a' }] } }));
vi.mock('@/engine', () => ({
  nextPlanet: () => 'mars',
  colonyLaunchBlock: () => null,
  cityRecord: () => ({}),
}));

const { launchColony } = await import('@/app/colony');
const { MANUAL_SLOT_IDS } = await import('@/persistence/db');

describe('vyslanie kolonizačnej lode', () => {
  beforeEach(() => {
    mocks.slots = [];
    mocks.saveToSlot.mockReset().mockResolvedValue(true);
    mocks.startColonyGame.mockReset();
  });

  it('s voľnou pozíciou mesto uloží a nepýta sa', async () => {
    const confirm = vi.fn(() => true);
    expect(await launchColony('legacy-a', confirm)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.saveToSlot).toHaveBeenCalledWith(MANUAL_SLOT_IDS[0]);
    expect(mocks.startColonyGame).toHaveBeenCalledOnce();
  });

  it('pri plných pozíciách sa pýta a po zrušení zostane pôvodné mesto', async () => {
    mocks.slots = MANUAL_SLOT_IDS.map((id) => ({ id }));
    const confirm = vi.fn(() => false);
    expect(await launchColony('legacy-a', confirm)).toBe(false);
    expect(confirm).toHaveBeenCalledOnce();
    expect(mocks.saveToSlot).not.toHaveBeenCalled();
    expect(mocks.startColonyGame).not.toHaveBeenCalled();
  });

  it('pri plných pozíciách po potvrdení odletí bez uloženia', async () => {
    mocks.slots = MANUAL_SLOT_IDS.map((id) => ({ id }));
    const confirm = vi.fn(() => true);
    expect(await launchColony('legacy-a', confirm)).toBe(true);
    expect(mocks.saveToSlot).not.toHaveBeenCalled();
    expect(mocks.startColonyGame).toHaveBeenCalledOnce();
  });

  it('keď uloženie zlyhá, loď neodletí', async () => {
    mocks.saveToSlot.mockResolvedValue(false);
    expect(await launchColony('legacy-a', () => true)).toBe(false);
    expect(mocks.startColonyGame).not.toHaveBeenCalled();
  });
});
