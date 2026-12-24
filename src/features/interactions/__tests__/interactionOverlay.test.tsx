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

const entry = (type: string, data: object) => ({ type: 'event', event: { type, data } });
const toolCall = (callId: string, args: string, name = 'bash') =>
  entry('tool/call', { callId, name, arguments: args });
const toolResult = (callId: string) => entry('tool/result', { message: { toolCallId: callId } });
const REASON = 'I only want to list the files.';
const asked = (callId: string, id = 'ask-1', reason = REASON) =>
  entry('approval/asked', { id, callId, toolName: 'bash', reason });
const decided = (id: string) => entry('approval/decided', { id, outcome: 'allowed-once' });

const NOT_SHOWN = 'The command could not be shown. Check it in DSH before you allow it.';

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
    reason: REASON,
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
  const disabled = (label: string) => renderer.container.queryAll(
    node => typeof node.props.onClick === 'function'
      && node.queryAll(child => child.props.children === label).length > 0,
  )[0]?.props.accessibilityState?.disabled === true;
  const buttons = { allow: !disabled('Allow once'), reject: !disabled('Reject') };
  return { controller, decision, renderer, text, buttons };
}

describe('approval card', () => {
  it('shows the command itself and the session it runs in', async () => {
    const { context, retain, release } = client('open', [
      toolCall('call-0', '{"command":"ls"}'),
      toolCall('call-1', '{"command":"rm -rf build\\nrm -rf dist","timeoutMs":5000}'),
      asked('call-1'),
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
    const { context } = client('open', [toolCall('call-1', '{"command":"rm -rf'), asked('call-1')]);
    const { renderer, text } = await renderApproval(context, CALL_ID);
    expect(text).toContain('{"command":"rm -rf');
    await act(async () => { renderer.unmount(); });
  });

  it('shows the pending call when the model reused its id', async () => {
    const { context } = client('open', [
      toolCall('call-1', '{"command":"ls"}'),
      toolResult('call-1'),
      toolCall('call-1', '{"command":"rm -rf ~"}'),
      asked('call-1'),
    ]);
    const { renderer, text } = await renderApproval(context, CALL_ID);
    expect(text).toContain('command: rm -rf ~');
    expect(text).not.toContain('command: ls');
    await act(async () => { renderer.unmount(); });
  });

  it('shows a command started from inside run_code', async () => {
    const nested = { rootCallId: 'root', parentCallId: 'root', subCallId: 'call-1', name: 'bash' };
    const { context } = client('open', [
      toolCall('root', '{"code":"…"}', 'run_code'),
      entry('tool/ptc-dispatch-start', { ...nested, arguments: { command: 'ls' } }),
      entry('tool/ptc-dispatch', { ...nested, arguments: { command: 'ls' } }),
      entry('tool/ptc-dispatch-start', { ...nested, arguments: { command: 'rm -rf ~' } }),
      asked('call-1'),
    ]);
    const { renderer, text } = await renderApproval(context, CALL_ID);
    expect(text).toContain('command: rm -rf ~');
    expect(text).not.toContain('command: ls');
    await act(async () => { renderer.unmount(); });
  });

  const ls = toolCall('call-1', '{"command":"ls"}');
  it.each<[string, object[]]>([
    ['already has a result', [ls, asked('call-1'), toolResult('call-1')]],
    ['shares its id with another unfinished call', [
      ls, toolCall('call-1', '{"command":"rm -rf ~"}'), asked('call-1'),
    ]],
    ['shares its id with a parallel call that finished', [
      ls, toolCall('call-1', '{"command":"rm -rf ~"}'), toolResult('call-1'), asked('call-1'),
    ]],
    ['overlapped two others with its id, one of them unfinished', [
      ls, ls, toolResult('call-1'), toolCall('call-1', '{"command":"rm -rf ~"}'), asked('call-1'),
    ]],
    ['was not the one asked about', [ls]],
    // Just after a reconnect the history can still end at an older request.
    ['was asked about for another reason', [ls, asked('call-1', 'old', 'Show the folder.')]],
    ['was asked about and already decided', [ls, asked('call-1', 'old'), decided('old')]],
    ['is for another tool', [toolCall('call-1', '{"command":"ls"}', 'read'), asked('call-1')]],
    ['has no arguments', [toolCall('call-1', ''), asked('call-1')]],
  ])('shows no command when the matching call %s', async (_case, entries) => {
    const { context } = client('open', entries);
    const { renderer, text } = await renderApproval(context, CALL_ID);
    expect(text).toContain(NOT_SHOWN);
    expect(text).not.toContain('command: ');
    await act(async () => { renderer.unmount(); });
  });

  it.each<[string, string, ToolCallId | undefined]>([
    ['the session cannot be opened', 'error', CALL_ID],
    ['the call is not in its history', 'open', CALL_ID],
    ['the request names no call', 'open', undefined],
  ])('says so when %s', async (_case, openState, callId) => {
    const { context } = client(openState, []);
    const { renderer, text, buttons } = await renderApproval(context, callId);
    expect(text).toContain(NOT_SHOWN);
    expect(buttons).toEqual({ allow: true, reject: true });
    await act(async () => { renderer.unmount(); });
  });

  it('does not trust a history whose stream failed', async () => {
    const { context } = client('error', [ls, asked('call-1')]);
    const { renderer, text } = await renderApproval(context, CALL_ID);
    expect(text).toContain(NOT_SHOWN);
    expect(text).not.toContain('command: ');
    await act(async () => { renderer.unmount(); });
  });

  it('can be rejected but not allowed while the command loads', async () => {
    const { context } = client('loading', []);
    const { renderer, text, buttons } = await renderApproval(context, CALL_ID);
    expect(text).toContain('Loading the command…');
    expect(buttons).toEqual({ allow: false, reject: true });
    await act(async () => { renderer.unmount(); });
  });
});
