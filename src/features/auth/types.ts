export interface User {
  id: string
  email: string
  name: string
  avatarUrl?: string | null
  googleId?: string | null
  subscriptionTier?: "free" | "detective_monthly" | "lifetime"
  subscriptionExpiresAt?: string | null
  subscriptionStartedAt?: string | null
  isPremium?: boolean
  tierNameBangla?: string
  /** Computed on the server from ADMIN_EMAILS; the list itself never reaches the client. */
  isAdmin?: boolean
  createdAt: string
}

export interface SavedMeter {
  id: string
  userId: string
  meterNumber: string
  customerNumber?: string
  customerName?: string
  address?: string
  tariff?: string
  sanctionedLoad?: string
  alias?: string
  isFavorite: boolean
  createdAt: string
  updatedAt: string
}
