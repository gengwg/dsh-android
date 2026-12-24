import { act } from 'react';
import { createRoot } from 'test-renderer';

import SessionRoute from '../../app/session/[id]';

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({ id: 'session-1' }),
}));

const mockStored = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockStored.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => { mockStored.set(key, value); }),
  deleteItemAsync: jest.fn(async (key: string) => { mockStored.delete(key); }),
}));

jest.mock('../client/DshClientProvider', () => ({
  useSessionListSnapshot: () => undefined,
}));

const mockPrompt = jest.fn();
jest.mock('./useConversation', () => {
  const session = { pendingSubmissions: [], openState: 'open' };
  const reference = {
    binding: {
      session: {
        beginSubmission: () => ({ requestId: 'request-1' }),
        prompt: (...args: unknown[]) => mockPrompt(...args),
      },
    },
  };
  return { useConversation: () => ({ reference, session, rows: [] }) };
});

const KEY = 'dsh.android.draft.session-1';

async function sendAndLeave() {
  mockStored.set(KEY, 'Delete the old branch');
  const renderer = createRoot();
  await act(async () => { renderer.render(<SessionRoute />); });
  const send = renderer.container.queryAll(
    node => typeof node.props.onClick === 'function'
      && node.queryAll(child => child.props.children === 'Send').length > 0,
  )[0];
  await act(async () => { send.props.onClick(); });
  await act(async () => { renderer.unmount(); });
}

describe('leaving a session right after sending', () => {
  it('does not bring the sent text back as a draft', async () => {
    mockPrompt.mockResolvedValue({ ok: true, value: { accepted: true } });
    await sendAndLeave();
    expect(mockPrompt).toHaveBeenCalledTimes(1);
    expect(mockStored.has(KEY)).toBe(false);
  });

  it('keeps the draft when the prompt was not accepted', async () => {
    mockPrompt.mockResolvedValue({ ok: false, error: { code: 'session/busy' } });
    await sendAndLeave();
    expect(mockStored.get(KEY)).toBe('Delete the old branch');
  });
});
