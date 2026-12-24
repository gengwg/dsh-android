import type { Context } from '@deepseek-ai/cordis';
import type { ToolCallId } from '@deepseek-ai/dsh-llm/brand';
import type { SessionId } from '@deepseek-ai/dsh-session/types';
import { act } from 'react';
import { createRoot } from 'test-renderer';

import { DshClientProvider } from '../../client/DshClientProvider';
import { InteractionOverlay } from '../InteractionOverlay';
import { InteractionProvider } from '../InteractionProvider';
import { NativeInteractionController } from '../interactionController';

const SESSION_ID = 'session-1' as SessionId;
const CALL_ID = 'call-1' as ToolCallId;

function observable<T>(value: T) {
  return { getSnapshot: () => value, subscribe: () => () => {} };
}

function toolCall(callId: string, args: string) {
  return { type: 'event', event: { type: 'tool/call', data: { callId, name: 'bash', arguments: args } } };
}

function client(openState: string, entries: object[]) {
  const release = jest.fn();
  const retain = jest.fn(() => ({
    binding: {
      session: observable({ openState }),
      eventSource: observable({ entries }),
    },
    ready: openState === 'error' ? Promise.reject(new Error('gone')) : Promise.resolve(),
    release,
  }));
  const context = {
    sessions: {
      retain,
      list: observable({ byId: { [SESSION_ID]: { displayTitle: 'Clean up the repo' } } }),
    },
  } as unknown as Context;
  return { context, retain, release };
}

async function renderApproval(context: Context, callId?: ToolCallId) {
  const controller = new NativeInteractionController();
  const decision = controller.receiveApproval(SESSION_ID, {
    toolName: 'bash',
    reason: 'I only want to list the files.',
    ...(callId === undefined ? {} : { callId }),
  }, async () => 'unavailable');
  const renderer = createRoot();
  await act(async () => {
    renderer.render(
      <InteractionProvider controller={controller}>
        <DshClientProvider context={context}><InteractionOverlay /></DshClientProvider>
      </InteractionProvider>,
    );
  });
  const text = renderer.container
    .queryAll(node => node.props.children !== undefined)
    .flatMap(node => [node.props.children].flat())
    .filter(child => typeof child === 'string')
    .join('\n');
  return { controller, decision, renderer, text };
}

describe('approval card', () => {
  it('shows the command itself and the session it runs in', async () => {
    const { context, retain, release } = client('open', [
      toolCall('call-0', '{"command":"ls"}'),
      toolCall('call-1', '{"command":"rm -rf build\\nrm -rf dist","timeoutMs":5000}'),
    ]);
    const { controller, renderer, text } = await renderApproval(context, CALL_ID);

    expect(text).toContain('Clean up the repo');
    expect(text).toContain('command: rm -rf build\nrm -rf dist\ntimeoutMs: 5000');
    expect(text).not.toContain('command: ls');
    expect(retain).toHaveBeenCalledTimes(1);

    await act(async () => { controller.answerApproval(controller.getSnapshot().pending[0]!.key, 'rejected'); });
    expect(release).toHaveBeenCalledTimes(1);
    await act(async () => { renderer.unmount(); });
  });

  it('shows arguments it cannot read as they are', async () => {
    const { context } = client('open', [toolCall('call-1', '{"command":"rm -rf')]);
    const { renderer, text } = await renderApproval(context, CALL_ID);
    expect(text).toContain('{"command":"rm -rf');
    await act(async () => { renderer.unmount(); });
  });

  it.each<[string, string, ToolCallId | undefined]>([
    ['the session cannot be opened', 'error', CALL_ID],
    ['the call is not in its history', 'open', CALL_ID],
    ['the request names no call', 'open', undefined],
  ])('says so when %s', async (_case, openState, callId) => {
    const { context } = client(openState, []);
    const { renderer, text } = await renderApproval(context, callId);
    expect(text).toContain('The command could not be shown. Check it in DSH before you allow it.');
    await act(async () => { renderer.unmount(); });
  });

  it('does not claim that before the session has loaded', async () => {
    const { context } = client('loading', []);
    const { renderer, text } = await renderApproval(context, CALL_ID);
    expect(text).toContain('Loading the command…');
    await act(async () => { renderer.unmount(); });
  });
});
