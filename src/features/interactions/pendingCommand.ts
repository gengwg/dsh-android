import type { SessionEventLikeEntry } from '@deepseek-ai/dsh-api-session-controller/client';
import type {} from '@deepseek-ai/dsh-tools/types';

import type { ApprovalInteractionCard } from './types';

/** One `name: value` line per argument, or the raw text when it is not a JSON object. */
function describeArguments(raw: unknown): string {
  let args = raw;
  if (typeof raw === 'string') {
    try {
      args = JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    return typeof raw === 'string' ? raw : JSON.stringify(raw);
  }
  return Object.entries(args)
    .map(([name, value]) => `${name}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join('\n');
}

/**
 * What the approval would run, or undefined unless the history leaves no doubt.
 * Models reuse call ids, and just after a reconnect the history can be out of
 * date, so an id alone can match a call that already ran. The call must be the only
 * unfinished one with that id, and the request must be the one last asked about it.
 */
export function pendingCommand(
  entries: readonly SessionEventLikeEntry[],
  { callId, toolName, reason }: Pick<ApprovalInteractionCard, 'callId' | 'toolName' | 'reason'>,
): string | undefined {
  // Results name only the id, so calls that overlapped stay in doubt until all of them end.
  let calls: { name: string; arguments: unknown }[] = [];
  let unfinished = 0;
  let askId: string | undefined;
  const started = (call: { name: string; arguments: unknown }) => {
    calls.push(call);
    unfinished += 1;
  };
  const finished = () => {
    unfinished = Math.max(0, unfinished - 1);
    if (unfinished === 0) calls = [];
  };
  for (const { event } of entries) {
    if (event.type === 'tool/call') {
      if (event.data.callId === callId) started(event.data);
    } else if (event.type === 'tool/ptc-dispatch-start') {
      // A call made from inside run_code.
      if (event.data.subCallId === callId) started(event.data);
    } else if (event.type === 'tool/result') {
      if (event.data.message.toolCallId === callId) finished();
    } else if (event.type === 'tool/ptc-dispatch') {
      if (event.data.subCallId === callId) finished();
    } else if (event.type === 'approval/asked') {
      if (event.data.callId === callId && event.data.reason === reason) askId = event.data.id;
    } else if (event.type === 'approval/decided') {
      if (event.data.id === askId) askId = undefined;
    }
  }
  const [call] = calls;
  if (askId === undefined || calls.length !== 1 || call.name !== toolName) return undefined;
  return describeArguments(call.arguments) || undefined;
}
