import { unstable_rethrow } from 'next/navigation';

/**
 * True for the error a server action call rejects with when the action ended in `redirect()`.
 * The router is already navigating to the target (its page arrived with the action response),
 * so callers treat it as success rather than a failure.
 */
export function isNavigationError(error: unknown): boolean {
  try {
    unstable_rethrow(error);
    return false;
  } catch {
    return true;
  }
}
