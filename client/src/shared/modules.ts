import {
  LayoutDashboard,
  Laptop,
  Monitor,
  Smartphone,
  Boxes,
  History,
  Settings,
  BookOpen,
  ShieldCheck,
  Layers,
  ArrowLeftRight,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { DeviceType } from './types';

export type ModuleKey =
  | 'home'
  | 'admins'
  | 'laptops'
  | 'pcs'
  | 'telefonos'
  | 'otros'
  | 'activos'
  | 'reasignaciones'
  | 'historico'
  | 'configuraciones'
  | 'conocimiento';
export interface ModuleDefinition {
  key: ModuleKey;
  label: string;
  icon: LucideIcon;
  group: 'Inicio' | 'Equipos' | 'Gestión' | 'Administración';
  ready: boolean;
}
export const modules: readonly ModuleDefinition[] = [
  { key: 'home', label: 'Inicio', icon: LayoutDashboard, group: 'Inicio', ready: true },
  { key: 'laptops', label: 'Laptops', icon: Laptop, group: 'Equipos', ready: true },
  { key: 'pcs', label: 'PCs', icon: Monitor, group: 'Equipos', ready: true },
  { key: 'telefonos', label: 'Teléfonos', icon: Smartphone, group: 'Equipos', ready: true },
  { key: 'otros', label: 'Otros dispositivos', icon: Boxes, group: 'Equipos', ready: true },
  { key: 'activos', label: 'Ciclo de activos', icon: Layers, group: 'Gestión', ready: true },
  { key: 'reasignaciones', label: 'Reasignaciones', icon: ArrowLeftRight, group: 'Gestión', ready: true },
  { key: 'historico', label: 'Histórico', icon: History, group: 'Gestión', ready: true },
  { key: 'configuraciones', label: 'Configuraciones', icon: Settings, group: 'Gestión', ready: true },
  { key: 'conocimiento', label: 'Base de conocimiento', icon: BookOpen, group: 'Gestión', ready: true },
  { key: 'admins', label: 'Admins', icon: ShieldCheck, group: 'Administración', ready: true },
];
export const equipmentTypes: Partial<Record<ModuleKey, DeviceType>> = {
  laptops: 'LAPTOP',
  pcs: 'PC',
  telefonos: 'TELEFONO',
  otros: 'OTRO',
};
export function currentModule(): ModuleKey {
  return modules.find((module) => '#' + module.key === window.location.hash.split('?')[0])?.key ?? 'home';
}
