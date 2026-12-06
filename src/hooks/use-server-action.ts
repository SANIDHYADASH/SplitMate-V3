'use client';

import { useCallback, useTransition } from 'react';
import { toast } from 'sonner';
import type { ActionResult } from '@/lib/action-result';
import { isNavigationError } from '@/lib/navigation';

/**
 * Runs a server action inside a transition and reports the outcome with a toast.
 * Resolves to the action result so callers can react (close dialogs, navigate, …).
 * Actions that end in `redirect()` pass `redirectToast`: the call then resolves as success with that
 * toast, while the router is already on its way to the target page.
 */
export function useServerAction() {
  const [pending, startTransition] = useTransition();

  const run = useCallback(
    <T>(
      action: () => Promise<ActionResult<T>>,
      options: { successToast?: boolean; redirectToast?: T extends undefined ? string : never } = {},
    ) =>
      new Promise<ActionResult<T>>((resolve) => {
        startTransition(async () => {
          try {
            const result = await action();
            if (!result.ok) toast.error(result.error);
            else if (result.message && options.successToast !== false) toast.success(result.message);
            resolve(result);
          } catch (e) {
            if (isNavigationError(e)) {
              if (!options.redirectToast) return resolve({ ok: false, error: 'Redirected' });
              toast.success(options.redirectToast);
              // `redirectToast` is only allowed for actions without result data.
              return resolve({ ok: true, data: undefined as T });
            }
            toast.error('Something went wrong. Please check your connection and try again.');
            resolve({ ok: false, error: 'Network error' });
          }
        });
      }),
    [],
  );

  return { pending, run };
}
