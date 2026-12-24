import type { SessionReference } from '@deepseek-ai/dsh-api-session-controller/client';
import { useEffect, useState } from 'react';

import { useDshClient, useSessionListSnapshot } from '../client/DshClientProvider';
import { useObservable } from '../client/useObservable';
import type { ApprovalInteractionCard } from './types';

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    mobileApproval: unknown;
  }
}

/** One `name: value` line per argument, or the raw text when it is not a JSON object. */
function describeArguments(raw: string): string {
  try {
    const args: unknown = JSON.parse(raw);
    if (typeof args !== 'object' || args === null || Array.isArray(args)) return raw;
    return Object.entries(args)
      .map(([name, value]) => `${name}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
      .join('\n');
  } catch {
    return raw;
  }
}

/**
 * Finds what an approval would run. The request carries only the tool name and
 * a reason the model wrote, so the call itself comes from the session history.
 */
export function useApprovalCall({ sessionId, callId }: ApprovalInteractionCard) {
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
  for (const { event } of entries) {
    if (event.type === 'tool/call' && event.data.callId === callId) {
      return { sessionTitle, command: describeArguments(event.data.arguments) };
    }
  }
  const loading = callId !== undefined && (openState === 'cold' || openState === 'loading');
  return {
    sessionTitle,
    command: loading
      ? 'Loading the command…'
      : 'The command could not be shown. Check it in DSH before you allow it.',
  };
}
