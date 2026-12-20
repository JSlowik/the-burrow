import type { PORTAL_TILES } from '../nav.ts';
import type { WallDoor, WallPanel } from './contract.ts';
import type { WallPlaceId } from './home/places.ts';

type Tile = (typeof PORTAL_TILES)[number]['id'];

// Wait for the first policy. A missing data block alone means unavailable,
// not disabled (Music, for example, reads independently of the board).
export function wallTileOn(panel: WallPanel | null, id: Tile): boolean {
  return panel !== null && !panel.disabledTiles?.includes(id);
}

const owners: Record<WallPlaceId, Tile[]> = {
  weather: ['map'], timer: ['map'], note: ['owlery'], dinner: ['grocery'],
  countdown: ['calendar', 'tasks'], koin: ['tasks'], people: ['pensieve', 'calendar'],
};

export function allowedPlaces(panel: WallPanel | null, places: readonly WallPlaceId[]) {
  return places.filter(place => owners[place].every(id => wallTileOn(panel, id)));
}

const doors: Record<WallDoor, [Tile, string][]> = {
  day: [['calendar', 'calendar'], ['pensieve', 'photos'], ['grocery', 'groceries'], ['owlery', 'post']],
  family: [['tasks', 'tasks'], ['scriptorium', 'verses']],
  house: [['map', 'the Map · lights · spells']],
};

/** No label means no enabled destination behind this door. */
export function doorLabel(panel: WallPanel | null, door: WallDoor): string {
  return doors[door].filter(([id]) => wallTileOn(panel, id)).slice(0, 2).map(([, label]) => label).join(' · ');
}
