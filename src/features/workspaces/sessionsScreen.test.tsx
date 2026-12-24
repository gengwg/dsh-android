import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client';
import * as SecureStore from 'expo-secure-store';
import { act } from 'react';
import { createRoot } from 'test-renderer';

import SessionsScreen from '../../app/index';

jest.mock('expo-router', () => ({
  Link: () => null,
  Stack: { Screen: () => null },
  router: { push: jest.fn() },
}));

const mockStored = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockStored.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => { mockStored.set(key, value); }),
  deleteItemAsync: jest.fn(async (key: string) => { mockStored.delete(key); }),
}));

let mockWorkspaces: Partial<WorkspaceSnapshot>;
jest.mock('../client/DshClientProvider', () => ({
  useDshClient: () => ({}),
  useSessionListSnapshot: () => ({ ids: [], byId: {}, phase: 'ready' }),
  useWorkspaceSnapshot: () => mockWorkspaces,
}));

const KEY = 'dsh.android.workspace';

function workspaces(phase: WorkspaceSnapshot['phase'], ids: string[]) {
  return {
    phase,
    items: ids.map(id => ({ workspaceId: id, title: id, sessionIds: [] })),
    archivedSessionIds: [],
    error: null,
  } as unknown as WorkspaceSnapshot;
}

describe('saved workspace', () => {
  beforeEach(() => {
    mockStored.clear();
    mockStored.set(KEY, 'second');
    jest.mocked(SecureStore.deleteItemAsync).mockClear();
  });

  it('survives a start where the list has not loaded yet', async () => {
    mockWorkspaces = workspaces('pending', []);
    const renderer = createRoot();
    await act(async () => { renderer.render(<SessionsScreen />); });

    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
    expect(mockStored.get(KEY)).toBe('second');

    mockWorkspaces = workspaces('ready', ['first', 'second']);
    await act(async () => { renderer.render(<SessionsScreen key="loaded" />); });
    expect(mockStored.get(KEY)).toBe('second');
    await act(async () => { renderer.unmount(); });
  });

  it('is replaced once the loaded list no longer has it', async () => {
    mockWorkspaces = workspaces('ready', ['first']);
    const renderer = createRoot();
    await act(async () => { renderer.render(<SessionsScreen />); });

    expect(mockStored.get(KEY)).toBe('first');
    await act(async () => { renderer.unmount(); });
  });
});
