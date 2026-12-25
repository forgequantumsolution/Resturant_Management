'use client';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { useEffect, useRef, useState } from 'react';

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'] as const;

/** Camera barcode scanning. Uses the browser's BarcodeDetector, or a locally served ZXing (WASM) build where it is missing. */
async function makeDetector() {
  const native = (globalThis as { BarcodeDetector?: { new (o: unknown): Detector; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (native) {
    const supported = (await native.getSupportedFormats?.()) ?? [];
    if (supported.includes('ean_13')) return new native({ formats: FORMATS.filter((f) => supported.includes(f)) });
  }
  const mod = await import('barcode-detector/ponyfill');
  mod.setZXingModuleOverrides({ locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? '/vendor/zxing_reader.wasm' : prefix + path) });
  return new mod.BarcodeDetector({ formats: [...FORMATS] }) as unknown as Detector;
}
interface Detector { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> }

export function CameraScanner({ open, onOpenChange, onScan, continuous }: { open: boolean; onOpenChange: (o: boolean) => void; onScan: (code: string) => void; continuous?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastCode, setLastCode] = useState<string | null>(null);
  const cb = useRef(onScan);
  cb.current = onScan;

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let stop = false;
    let recent = { code: '', at: 0 };
    setError(null); setLastCode(null);
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use the camera here. Camera access needs HTTPS (or localhost).');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
        if (stop) return;
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const detector = await makeDetector();
        const tick = async () => {
          if (stop) return;
          try {
            if (v.readyState >= 2) {
              const [hit] = await detector.detect(v);
              // Ignore the same code held in front of the camera for 2 s, so one pack counts once.
              if (hit?.rawValue && !(hit.rawValue === recent.code && performance.now() - recent.at < 2000)) {
                recent = { code: hit.rawValue, at: performance.now() };
                setLastCode(hit.rawValue);
                cb.current(hit.rawValue);
                if (!continuous) { onOpenChange(false); return; }
              }
            }
          } catch { /* a frame that could not be decoded */ }
          setTimeout(tick, 180);
        };
        tick();
      } catch (e) {
        setError((e as Error).name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access in the browser and try again.' : (e as Error).message);
      }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [open, continuous, onOpenChange]);

  return (
    <Dialog isOpen={open} onOpenChange={onOpenChange} width={560}>
      <VStack gap={3}>
        <DialogHeader title="Scan with camera" subtitle="Hold the barcode inside the frame. It is read automatically." onOpenChange={onOpenChange} />
        {error ? <Banner status="error" title="Camera unavailable" description={error} /> : (
          // astryx-exception: live camera preview needs a native <video>; Astryx has no media-capture component.
          <video ref={video} muted playsInline className="aspect-video w-full rounded-[var(--radius-container)] bg-black object-cover" />
        )}
        <HStack justify="between" align="center" gap={2}>
          <Text type="supporting" size="sm">{lastCode ? `Last read: ${lastCode}` : continuous ? 'Keeps scanning until you close it.' : 'Closes after the first read.'}</Text>
          <Button label="Done" onClick={() => onOpenChange(false)} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
