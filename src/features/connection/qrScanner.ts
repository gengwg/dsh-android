import { CameraView } from 'expo-camera';

const CANCELLED = 'ERR_BARCODE_SCANNING_CANCELLED';

/**
 * Opens the Google code scanner, which runs in Play services and needs no
 * camera permission. Resolves to the QR text, or undefined if the user backs
 * out; rejects when no scanner is available.
 */
export async function scanDshQrCode(): Promise<string | undefined> {
  // launchScanner silently does nothing when the scanner is missing.
  if (!CameraView.isModernBarcodeScannerAvailable) {
    throw new Error('QR scanner unavailable');
  }
  let scanned: string | undefined;
  const subscription = CameraView.onModernBarcodeScanned((event) => {
    scanned = event.data;
  });
  try {
    // Android sends the scan event before this promise resolves.
    await CameraView.launchScanner({ barcodeTypes: ['qr'] });
  } catch (error) {
    if ((error as { code?: unknown }).code === CANCELLED) return undefined;
    throw error;
  } finally {
    subscription.remove();
  }
  return scanned;
}
