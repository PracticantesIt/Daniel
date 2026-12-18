import { Boxes, Laptop, Monitor, Smartphone } from 'lucide-react';
import type { DeviceType } from '../../shared/types';
import type { OptionKind } from './OptionEditor';

export type CatalogKey = 'models' | OptionKind;
export const labels: Record<CatalogKey, string> = {
  models: 'Modelos',
  brands: 'Marcas',
  areas: 'Áreas',
  locations: 'Ubicaciones',
};
export const singular: Record<CatalogKey, string> = {
  models: 'modelo',
  brands: 'marca',
  areas: 'área',
  locations: 'ubicación',
};
export const typeLabels: Record<DeviceType, string> = {
  LAPTOP: 'Laptop',
  PC: 'PC',
  TELEFONO: 'Teléfono',
  OTRO: 'Otros dispositivos',
};
/** Texto sin acentos y en minúsculas para buscar. */
export const normalize = (value: string): string =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es');
export const icons = { LAPTOP: Laptop, PC: Monitor, TELEFONO: Smartphone, OTRO: Boxes };
