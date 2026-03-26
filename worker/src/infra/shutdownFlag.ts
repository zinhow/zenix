/**
 * Global shutdown flag — when true, session finalization is blocked
 * to preserve sessions for recovery on next boot.
 */
export let shutdownInProgress = false;

export function setShutdownInProgress(value: boolean): void {
  shutdownInProgress = value;
}
