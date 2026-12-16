import { CameraView } from 'expo-camera';

// Play services reports Back in the open scanner as a failed scan, not a
// cancelled one (seen on an Android 16 emulator), so both mean "dismissed".
const DISMISSED = new Set(['ERR_BARCODE_SCANNING_CANCELLED', 'ERR_BARCODE_SCANNING_FAILED']);
const SCAN_EVENT_GRACE_MS = 1000;

/**
 * Opens the Google code scanner, which runs in Play services and needs no
 * camera permission. Resolves to the QR text, or undefined if the scanner was
 * dismissed; rejects when it cannot open.
 */
export async function scanDshQrCode(): Promise<string | undefined> {
  // launchScanner silently does nothing when the scanner is missing.
  if (!CameraView.isModernBarcodeScannerAvailable) {
    throw new Error('QR scanner unavailable');
  }
  let resolveScan: (data: string) => void = () => {};
  const scan = new Promise<string>((resolve) => {
    resolveScan = resolve;
  });
  const subscription = CameraView.onModernBarcodeScanned((event) => {
    resolveScan(event.data);
  });
  try {
    await CameraView.launchScanner({ barcodeTypes: ['qr'] });
    // A resolved launch means a code was read; its event travels on a separate
    // channel and normally arrives first, so wait briefly in case it is late.
    return await Promise.race([scan, delay(SCAN_EVENT_GRACE_MS)]);
  } catch (error) {
    if (DISMISSED.has(errorCode(error))) return undefined;
    throw error;
  } finally {
    subscription.remove();
  }
}

// withCodedExceptionNames keeps class names through R8, but not the nested-class
// metadata, so release builds prefix the outer class: ERR_CAMERA_EXCEPTIONS$_...
function errorCode(error: unknown): string {
  return String((error as { code?: unknown }).code).replace(/^ERR_[A-Z_]+\$_/, 'ERR_');
}

function delay(ms: number): Promise<undefined> {
  return new Promise((resolve) => setTimeout(() => resolve(undefined), ms));
}
