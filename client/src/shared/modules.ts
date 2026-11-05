import { LayoutDashboard, Laptop, Monitor, Smartphone, Boxes, History, Settings, BookOpen, ShieldCheck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type ModuleKey = 'home' | 'admins' | 'laptops' | 'pcs' | 'telefonos' | 'otros' | 'historico' | 'configuraciones' | 'conocimiento';
export interface ModuleDefinition { key: ModuleKey; label: string; icon: LucideIcon; group: 'Inicio' | 'Equipos' | 'Gestión' | 'Administración'; ready: boolean }
export const modules: readonly ModuleDefinition[] = [
  { key: 'home', label: 'Inicio', icon: LayoutDashboard, group: 'Inicio', ready: true },
  { key: 'laptops', label: 'Laptops', icon: Laptop, group: 'Equipos', ready: false },
  { key: 'pcs', label: 'PCs', icon: Monitor, group: 'Equipos', ready: false },
  { key: 'telefonos', label: 'Teléfonos', icon: Smartphone, group: 'Equipos', ready: false },
  { key: 'otros', label: 'Otros dispositivos', icon: Boxes, group: 'Equipos', ready: false },
  { key: 'historico', label: 'Histórico', icon: History, group: 'Gestión', ready: false },
  { key: 'configuraciones', label: 'Configuraciones', icon: Settings, group: 'Gestión', ready: false },
  { key: 'conocimiento', label: 'Bases de conocimiento', icon: BookOpen, group: 'Gestión', ready: false },
  { key: 'admins', label: 'Admins', icon: ShieldCheck, group: 'Administración', ready: true },
];
export function currentModule(): ModuleKey { return modules.find(module => '#' + module.key === window.location.hash)?.key ?? 'home'; }
