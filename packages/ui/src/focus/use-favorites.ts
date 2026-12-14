import { useState } from 'react';
export type Pin = {
  block: string;
  port: string;
  source: string;
  label: string;
};
export function useFavorites() {
  const [pins, setPins] = useState<Pin[]>([]);
  const [visible, show] = useState(false);
  return { pins, setPins, visible, show };
}
export type FavoritesState = ReturnType<typeof useFavorites>;
