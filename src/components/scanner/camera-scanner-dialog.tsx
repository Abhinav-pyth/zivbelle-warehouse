'use client';

import * as React from 'react';
import type { IScannerControls } from '@zxing/browser';
import { Camera, Flashlight, FlashlightOff, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Spinner } from '@/components/ui/feedback';

/**
 * Mobile / webcam scanner powered by @zxing/browser.
 * Decodes Code 128, QR, EAN and other formats supported by ZXing.
 */
export function CameraScannerDialog({ open, onClose, onDetected, busy = false }: { open: boolean; onClose: () => void; onDetected: (text: string) => void; busy?: boolean }) {
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const controlsRef = React.useRef<IScannerControls | null>(null);
  const handledRef = React.useRef(false);
  const [starting, setStarting] = React.useState(false);
  const [error, setError] = React.useState('');
  const [ready, setReady] = React.useState(false);
  const [torchSupported, setTorchSupported] = React.useState(false);
  const [torchOn, setTorchOn] = React.useState(false);
  const [captured, setCaptured] = React.useState('');
  const prevBusyRef = React.useRef(busy);
  React.useEffect(() => {
    const wasBusy = prevBusyRef.current;
    prevBusyRef.current = busy;
    if (wasBusy && !busy && handledRef.current) {
      const timer = window.setTimeout(() => { handledRef.current = false; setCaptured(''); }, 500);
      return () => window.clearTimeout(timer);
    }
  }, [busy]);

  function stop() {
    try { controlsRef.current?.stop(); } catch { /* already stopped */ }
    controlsRef.current = null;
    const video = videoRef.current;
    const stream = video?.srcObject as MediaStream | null;
    stream?.getTracks().forEach((t) => t.stop());
    if (video) video.srcObject = null;
    setReady(false);
    setTorchOn(false);
    setTorchSupported(false);
  }

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    handledRef.current = false;
    setCaptured('');
    setError(''); setStarting(true); setReady(false);
    (async () => {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        const reader = new BrowserMultiFormatReader();
        if (!videoRef.current) return;
        const controls = await reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } } }, videoRef.current, (result) => {
          if (!result || cancelled) return;
          const text = result.getText();
          if (!text || handledRef.current) return;
          handledRef.current = true;
          setCaptured(text);
          onDetected(text);
        });
        if (cancelled) { controls.stop(); return; }
        controlsRef.current = controls;
        setReady(true);
        // Detect torch support after the stream starts
        window.setTimeout(() => {
          const video = videoRef.current;
          const stream = video?.srcObject as MediaStream | null;
          const track = stream?.getVideoTracks()[0];
          if (track && typeof track.getCapabilities === 'function') {
            const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
            setTorchSupported(Boolean(caps.torch));
          }
        }, 700);
      } catch (err) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name ?? '';
        if (name === 'NotAllowedError' || name === 'SecurityError') setError('Camera permission was denied. Allow camera access in the browser settings, or use the USB scanner / manual SKU entry.');
        else if (name === 'NotFoundError' || name === 'OverconstrainedError') setError('No camera was found on this device. Use the USB scanner or type the SKU manually.');
        else setError('Camera could not start. Close other apps using the camera and try again, or enter the SKU manually.');
      } finally {
        if (!cancelled) setStarting(false);
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function toggleTorch() {
    const video = videoRef.current;
    const stream = video?.srcObject as MediaStream | null;
    const track = stream?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] } as unknown as MediaTrackConstraints);
      setTorchOn(next);
    } catch {
      setError('Torch is not available on this camera.');
    }
  }

  function handleClose() {
    stop();
    onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title="Camera scanner"
      description="Point the rear camera at a Code 128, QR or EAN barcode. Hold steady inside the frame."
      size="lg"
      footer={
        <>
          {torchSupported ? (
            <Button variant="secondary" onClick={toggleTorch}>{torchOn ? <FlashlightOff /> : <Flashlight />}{torchOn ? 'Torch off' : 'Torch on'}</Button>
          ) : null}
          {captured ? (
            <Button onClick={() => { setCaptured(''); handledRef.current = false; }}><Camera /> Scan next barcode</Button>
          ) : null}
          <Button variant="secondary" onClick={handleClose}><Square /> Stop camera</Button>
        </>
      }
    >
      {error ? <Alert variant="error" className="mb-3">{error}</Alert> : null}
      <div className="relative overflow-hidden rounded-xl border border-neutral-800 bg-black" style={{ aspectRatio: '4 / 3' }}>
        <video ref={videoRef} className="h-full w-full object-cover" muted playsInline aria-label="Camera scanner preview" />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-[58%] w-[78%] rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]" />
        </div>
        {starting && !error ? <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-xs font-medium text-white"><Spinner className="border-white/40 border-t-white" /> Starting camera…</div> : null}
        {ready && !captured ? <div className="absolute bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/70 px-3 py-1 text-[11px] font-medium text-white"><Camera className="mr-1 inline h-3 w-3" /> Camera ready — scanning for barcodes</div> : null}
        {captured ? <div className="absolute bottom-2 left-1/2 w-[90%] -translate-x-1/2 rounded-lg bg-white/95 px-3 py-2 text-center text-xs font-semibold text-ink shadow">Captured <span className="font-mono">{captured}</span> — press “Scan next barcode” for the next item</div> : null}
      </div>
      <p className="mt-3 text-xs leading-relaxed text-neutral-500">If the camera is not available, close this window and use the USB scanner or type the SKU in the scan box. Camera access needs HTTPS (or localhost).</p>
    </Dialog>
  );
}
