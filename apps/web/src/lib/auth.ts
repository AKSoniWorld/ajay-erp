import type { AuthUser } from '@ajay/shared';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { phone, phoneSession } from './phone';

const AUTH_KEY = 'ajay-auth';
/** Inside the Android app its sign-in is used. The refresh code stays with the app; the word only says that there is one. */
const lent = phone ? phoneSession() : null;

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
  user: lent?.user ?? null, accessToken: lent?.accessToken ?? null, refreshToken: lent ? 'in the app' : null, activeBranchId: lent?.branchId ?? null,
  setSession: (t, user) => set({ ...t, user,
    activeBranchId: get().activeBranchId && user.branchIds.includes(get().activeBranchId!) ? get().activeBranchId : (user.branchIds[0] ?? null) }),
  setTokens: t => set(t),
  setBranch: id => set({ activeBranchId: id }),
  logout: () => { set({ user: null, accessToken: null, refreshToken: null }); phone?.signedOut(); },
}), { name: AUTH_KEY, partialize: (s): Partial<AuthState> => (phone ? {} : { user: s.user, refreshToken: s.refreshToken, activeBranchId: s.activeBranchId }) }));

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
