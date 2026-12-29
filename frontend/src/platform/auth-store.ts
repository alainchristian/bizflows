import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

export interface PlatformUser {
  id: string
  email: string
  fullName: string
  role: string
  lastLoginAt: string | null
}

interface PlatformAuthState {
  accessToken: string | null
  user: PlatformUser | null
  setAuth: (auth: { accessToken: string; user: PlatformUser }) => void
  setUser: (user: PlatformUser) => void
  clearAuth: () => void
}

export const usePlatformAuthStore = create<PlatformAuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      user: null,
      setAuth: ({ accessToken, user }) => set({ accessToken, user }),
      setUser: (user) => set({ user }),
      clearAuth: () => set({ accessToken: null, user: null }),
    }),
    {
      name: 'bizflow-platform-auth',
      storage: createJSONStorage(() => sessionStorage),
    },
  ),
)
