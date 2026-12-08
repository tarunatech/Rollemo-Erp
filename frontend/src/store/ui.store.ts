import { create } from 'zustand';
import { appConfig, type PlantCode } from '@/app/config/app.config';

export type CurrencyCode = 'INR' | 'USD';

interface UiState {
  sidebarCollapsed: boolean;
  mobileSidebarOpen: boolean;
  activePlant: PlantCode;
  currency: CurrencyCode;
  toggleSidebar: () => void;
  setMobileSidebarOpen: (open: boolean) => void;
  setActivePlant: (plant: PlantCode) => void;
  setCurrency: (currency: CurrencyCode) => void;
}

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: false,
  mobileSidebarOpen: false,
  activePlant: appConfig.defaultPlant,
  currency: 'INR',
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setMobileSidebarOpen: (open) => set({ mobileSidebarOpen: open }),
  setActivePlant: (activePlant) => set({ activePlant }),
  setCurrency: (currency) => set({ currency }),
}));
