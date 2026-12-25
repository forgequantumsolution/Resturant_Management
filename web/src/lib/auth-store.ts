'use client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Action = 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'export' | 'print';
export type Permissions = Record<string, Action[]>;

export interface Branch { _id: string; name: string; code: string; city?: string; settings: Record<string, unknown> & { currencySymbol?: string; taxes?: { name: string; rate: number }[]; kdsDelayMinutes?: number; requireTableForDineIn?: boolean } }
export interface Profile {
  user: { _id: string; name: string; email: string; phone?: string; role: { key: string; name: string }; department?: { name: string } };
  restaurant: { _id: string; name: string; gstin?: string; address?: string; phone?: string };
  branches: Branch[];
  permissions: Permissions;
  roleKey: string;
  allBranches: boolean;
}

interface AuthState {
  token: string | null;
  profile: Profile | null;
  branchId: string | null;
  sidebarCollapsed: boolean;
  setSession: (token: string, profile?: Profile) => void;
  setToken: (token: string | null) => void;
  setProfile: (p: Profile) => void;
  setBranch: (id: string) => void;
  toggleSidebar: () => void;
  clear: () => void;
}

/** Access token lives in memory only; branch choice and UI prefs persist. */
export const useAuth = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      profile: null,
      branchId: null,
      sidebarCollapsed: false,
      setSession: (token, profile) => {
        set({ token, ...(profile ? { profile } : {}) });
        if (profile) get().setProfile(profile);
      },
      setToken: (token) => set({ token }),
      setProfile: (profile) => {
        const current = get().branchId;
        const valid = profile.branches.some((b) => b._id === current);
        set({ profile, branchId: valid ? current : profile.branches[0]?._id ?? null });
      },
      setBranch: (branchId) => set({ branchId }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      clear: () => set({ token: null, profile: null }),
    }),
    { name: 'rms-prefs', partialize: (s) => ({ branchId: s.branchId, sidebarCollapsed: s.sidebarCollapsed }) },
  ),
);

export function can(profile: Profile | null, module: string, action: Action = 'view') {
  if (!profile) return false;
  if (profile.roleKey === 'super_admin') return true;
  return !!profile.permissions?.[module]?.includes(action);
}

export const useCan = (module: string, action: Action = 'view') => can(useAuth((s) => s.profile), module, action);
export const useBranch = () => {
  const { profile, branchId } = useAuth();
  return profile?.branches.find((b) => b._id === branchId) ?? null;
};
