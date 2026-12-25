import type { AuthUser } from '@ajay/shared';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const AUTH_KEY = 'ajay-auth';

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;      // kept in memory only
  refreshToken: string | null;     // persisted so the shop device stays signed in (also offline)
  activeBranchId: string | null;   // the branch this device is working for
  setSession: (t: { accessToken: string; refreshToken: string }, user: AuthUser) => void;
  setTokens: (t: { accessToken: string; refreshToken: string }) => void;
  setBranch: (id: string) => void;
  logout: () => void;
}

export const useAuth = create<AuthState>()(persist((set, get) => ({
  user: null, accessToken: null, refreshToken: null, activeBranchId: null,
  setSession: (t, user) => set({ ...t, user,
    activeBranchId: get().activeBranchId && user.branchIds.includes(get().activeBranchId!) ? get().activeBranchId : (user.branchIds[0] ?? null) }),
  setTokens: t => set(t),
  setBranch: id => set({ activeBranchId: id }),
  logout: () => set({ user: null, accessToken: null, refreshToken: null }),
}), { name: AUTH_KEY, partialize: s => ({ user: s.user, refreshToken: s.refreshToken, activeBranchId: s.activeBranchId }) }));

/** What the browser has stored now. Another tab may have renewed the sign-in since this tab read it. */
export function storedAuth(): { user: AuthUser | null; refreshToken: string | null; activeBranchId: string | null } | null {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY) ?? 'null')?.state ?? null; } catch { return null; }
}

/** Tabs share one sign-in: the newest code, a sign-out and a change of user reach every tab. The branch chosen in a tab stays its own. */
if (typeof window !== 'undefined') window.addEventListener('storage', e => {
  if (e.key !== AUTH_KEY) return;
  const there = storedAuth(), here = useAuth.getState();
  if (!there?.refreshToken || !there.user) { if (here.refreshToken) here.logout(); return; }
  if (there.user.id !== here.user?.id) useAuth.setState({ user: there.user, refreshToken: there.refreshToken, activeBranchId: there.activeBranchId, accessToken: null });
  else if (there.refreshToken !== here.refreshToken) useAuth.setState({ refreshToken: there.refreshToken });
});
