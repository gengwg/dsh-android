import { CameraView } from 'expo-camera';

import { scanDshQrCode } from './qrScanner';

jest.mock('expo-camera', () => ({
  CameraView: {
    isModernBarcodeScannerAvailable: true,
    launchScanner: jest.fn(),
    onModernBarcodeScanned: jest.fn(),
  },
}));

const camera = CameraView as unknown as {
  isModernBarcodeScannerAvailable: boolean;
  launchScanner: jest.Mock;
  onModernBarcodeScanned: jest.Mock;
};

describe('scanDshQrCode', () => {
  let remove: jest.Mock;
  let emit: (event: { data: string }) => void;

  beforeEach(() => {
    camera.isModernBarcodeScannerAvailable = true;
    remove = jest.fn();
    camera.onModernBarcodeScanned.mockImplementation((listener) => {
      emit = listener;
      return { remove };
    });
  });

  it('returns the scanned QR text and stops listening', async () => {
    camera.launchScanner.mockImplementation(async () => {
      emit({ data: 'https://dsh.test/?login=qr#ticket' });
    });

    await expect(scanDshQrCode()).resolves.toBe('https://dsh.test/?login=qr#ticket');
    expect(camera.launchScanner).toHaveBeenCalledWith({ barcodeTypes: ['qr'] });
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('waits for a scan event that arrives after the launch resolves', async () => {
    camera.launchScanner.mockImplementation(async () => {
      setTimeout(() => emit({ data: 'https://dsh.test/?login=qr#late' }), 10);
    });

    await expect(scanDshQrCode()).resolves.toBe('https://dsh.test/?login=qr#late');
  });

  it('returns undefined when the user cancels', async () => {
    camera.launchScanner.mockRejectedValue(
      Object.assign(new Error('Barcode scanning was cancelled'), {
        code: 'ERR_BARCODE_SCANNING_CANCELLED',
      }),
    );

    await expect(scanDshQrCode()).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('returns undefined when Play services reports Back as a failed scan', async () => {
    camera.launchScanner.mockRejectedValue(
      Object.assign(new Error('Barcode scanning failed'), {
        code: 'ERR_BARCODE_SCANNING_FAILED',
      }),
    );

    await expect(scanDshQrCode()).resolves.toBeUndefined();
  });

  it('recognizes the outer-class-prefixed codes of minified release builds', async () => {
    camera.launchScanner.mockRejectedValue(
      Object.assign(new Error('Barcode scanning failed'), {
        code: 'ERR_CAMERA_EXCEPTIONS$_BARCODE_SCANNING_FAILED',
      }),
    );

    await expect(scanDshQrCode()).resolves.toBeUndefined();
  });

  it('rejects when Play services cannot scan', async () => {
    camera.launchScanner.mockRejectedValue(
      Object.assign(new Error('Google Play Services unavailable'), {
        code: 'ERR_GOOGLE_PLAY_SERVICES_UNAVAILABLE',
      }),
    );
    await expect(scanDshQrCode()).rejects.toThrow('Google Play Services unavailable');
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('rejects without opening anything when no scanner exists', async () => {
    camera.isModernBarcodeScannerAvailable = false;
    camera.launchScanner.mockClear();
    await expect(scanDshQrCode()).rejects.toThrow('QR scanner unavailable');
    expect(camera.launchScanner).not.toHaveBeenCalled();
  });
});
