// The one definition of a citation marker, "[1]" or "[1, 2]", shared by the citation check and the interface.
export const MARKERS = /\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g;
export function citationMarkers(text: string): number[] {
  return [...text.matchAll(MARKERS)].flatMap(match => match[1].split(',').map(Number));
}
