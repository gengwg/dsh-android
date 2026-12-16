import { act } from 'react';
import { createRoot } from 'test-renderer';

import { ConnectScreen } from './ConnectScreen';

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
}));

const mockController = { connect: jest.fn(), connectWithQr: jest.fn() };
const mockScan = jest.fn();

jest.mock('./ConnectionProvider', () => ({
  useConnection: () => ({
    controller: mockController,
    snapshot: { status: 'disconnected' },
  }),
}));

jest.mock('./qrScanner', () => ({
  scanDshQrCode: () => mockScan(),
}));

describe('ConnectScreen', () => {
  it('toggles launch-token visibility', async () => {
    const renderer = createRoot();
    await act(async () => {
      renderer.render(<ConnectScreen />);
    });

    const tokenInput = () => renderer.container.queryAll(
      node => node.props.accessibilityLabel === 'DSH launch token',
    )[0];
    const visibilityButton = () => renderer.container.queryAll(
      node => (node.props.accessibilityLabel === 'Show launch token'
        || node.props.accessibilityLabel === 'Hide launch token')
        && typeof node.props.onClick === 'function',
    )[0];

    expect(tokenInput().props.secureTextEntry).toBe(true);
    await act(async () => {
      visibilityButton().props.onClick();
    });
    expect(tokenInput().props.secureTextEntry).toBe(false);

    await act(async () => {
      visibilityButton().props.onClick();
    });
    expect(tokenInput().props.secureTextEntry).toBe(true);

    await act(async () => {
      renderer.unmount();
    });
  });

  function scanButton(renderer: ReturnType<typeof createRoot>) {
    return renderer.container.queryAll(
      node => node.props.accessibilityLabel === 'Scan QR code'
        && typeof node.props.onClick === 'function',
    )[0];
  }

  function texts(renderer: ReturnType<typeof createRoot>): string[] {
    return renderer.container
      .queryAll(node => typeof node.props.children === 'string')
      .map(node => node.props.children as string);
  }

  it('signs in with the scanned QR code', async () => {
    mockScan.mockResolvedValueOnce('https://dsh.test/?login=qr#ticket');
    mockController.connectWithQr.mockClear();
    const renderer = createRoot();
    await act(async () => {
      renderer.render(<ConnectScreen />);
    });

    await act(async () => {
      scanButton(renderer).props.onClick();
    });

    expect(mockController.connectWithQr).toHaveBeenCalledWith({
      qrUrl: 'https://dsh.test/?login=qr#ticket',
      allowInsecureHttp: false,
    });
    await act(async () => {
      renderer.unmount();
    });
  });

  it('ignores a second tap while a scan is open', async () => {
    let finish: (value: string) => void = () => {};
    mockScan.mockReset();
    mockScan.mockImplementation(() => new Promise<string>((resolve) => {
      finish = resolve;
    }));
    mockController.connectWithQr.mockClear();
    const renderer = createRoot();
    await act(async () => {
      renderer.render(<ConnectScreen />);
    });

    await act(async () => {
      scanButton(renderer).props.onClick();
      scanButton(renderer).props.onClick();
    });
    await act(async () => {
      finish('https://dsh.test/?login=qr#ticket');
    });

    expect(mockScan).toHaveBeenCalledTimes(1);
    expect(mockController.connectWithQr).toHaveBeenCalledTimes(1);
    mockScan.mockReset();
    await act(async () => {
      renderer.unmount();
    });
  });

  it('does nothing when the scan is cancelled', async () => {
    mockScan.mockResolvedValueOnce(undefined);
    mockController.connectWithQr.mockClear();
    const renderer = createRoot();
    await act(async () => {
      renderer.render(<ConnectScreen />);
    });

    await act(async () => {
      scanButton(renderer).props.onClick();
    });

    expect(mockController.connectWithQr).not.toHaveBeenCalled();
    await act(async () => {
      renderer.unmount();
    });
  });

  it('falls back to a launch token when no scanner is available', async () => {
    mockScan.mockRejectedValueOnce(new Error('unavailable'));
    mockController.connectWithQr.mockClear();
    const renderer = createRoot();
    await act(async () => {
      renderer.render(<ConnectScreen />);
    });

    await act(async () => {
      scanButton(renderer).props.onClick();
    });

    expect(mockController.connectWithQr).not.toHaveBeenCalled();
    expect(texts(renderer)).toContain(
      'The QR scanner could not start. Use a launch token instead.',
    );
    await act(async () => {
      renderer.unmount();
    });
  });
});
