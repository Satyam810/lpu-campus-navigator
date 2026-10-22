/**
 * The name stored for a building OpenStreetMap has no name for. It is a marker,
 * not a name: the app shows such buildings as unnamed and never offers them in
 * search (plan non-negotiable 3: no invented LPU data).
 */
export const UNNAMED_BUILDING = 'Unnamed building';

export const isUnnamed = (name: string) => name === UNNAMED_BUILDING;
