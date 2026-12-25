export interface DashboardAuthGuardInput {
  isGuest: boolean;
  isGuestReady: boolean;
  isLoadingUser: boolean;
  userId: string | null | undefined;
}

/**
 * Returns true only when hydration has finished and the visitor is neither
 * an authenticated user nor in Guest Mode.
 */
export function shouldRedirectFromDashboard(input: DashboardAuthGuardInput): boolean {
  if (!input.isGuestReady || input.isLoadingUser) {
    return false;
  }
  if (input.isGuest) {
    return false;
  }
  return !String(input.userId || '').trim();
}
