import type { SessionReference } from '@deepseek-ai/dsh-api-session-controller/client';
import { useEffect, useState } from 'react';

import { useDshClient, useSessionListSnapshot } from '../client/DshClientProvider';
import { useObservable } from '../client/useObservable';
import { pendingCommand } from './pendingCommand';
import type { ApprovalInteractionCard } from './types';

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    mobileApproval: unknown;
  }
}

/**
 * Finds what an approval would run. The request carries only the tool name and
 * a reason the model wrote, so the call itself comes from the session history.
 */
export function useApprovalCall(card: ApprovalInteractionCard) {
  const { sessionId, callId } = card;
  const client = useDshClient();
  const [reference, setReference] = useState<SessionReference>();

  useEffect(() => {
    if (callId === undefined) return;
    let active = true;
    const next = client.sessions.retain(sessionId, { source: 'mobileApproval' });
    void Promise.resolve().then(() => {
      if (active) setReference(next);
    });
    void next.ready.catch(() => {
      // The session snapshot's openState reports the failure.
    });
    return () => {
      active = false;
      next.release();
      setReference(undefined);
    };
  }, [callId, client, sessionId]);

  const sessionTitle = useSessionListSnapshot()?.byId[sessionId]?.displayTitle ?? sessionId;
  const openState = useObservable(reference?.binding.session)?.openState ?? 'loading';
  const entries = useObservable(reference?.binding.eventSource)?.entries ?? [];
  // A history that is not open can be out of date.
  const command = openState === 'open' ? pendingCommand(entries, card) : undefined;
  const loading = command === undefined && callId !== undefined
    && (openState === 'cold' || openState === 'loading');
  return {
    sessionTitle,
    loading,
    command: command ?? (loading
      ? 'Loading the command…'
      : 'The command could not be shown. Check it in DSH before you allow it.'),
  };
}
