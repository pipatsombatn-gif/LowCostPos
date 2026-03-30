import React, { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff } from 'lucide-react';
import { cn } from '../lib/utils';

type BarcodeDetectorCtor = new (opts: { formats: string[] }) => {
  detect: (source: ImageBitmapSource) => Promise<{ rawValue: string }[]>;
};

function getBarcodeDetector(): BarcodeDetectorCtor | null {
  if (typeof window === 'undefined') return null;
  const BD = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return BD ?? null;
}

export const QrScanPromptPay: React.FC<{
  onDecoded: (payload: string) => void;
}> = ({ onDecoded }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onDecodedRef = useRef(onDecoded);
  onDecodedRef.current = onDecoded;

  const [supported, setSupported] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastRead, setLastRead] = useState<string | null>(null);

  useEffect(() => {
    setSupported(!!getBarcodeDetector());
  }, []);

  useEffect(() => {
    if (!cameraOn || !supported) return;
    const video = videoRef.current;
    if (!video) return;

    const BD = getBarcodeDetector();
    if (!BD) return;

    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const detector = new BD({ formats: ['qr_code'] });

    const start = async () => {
      setError(null);
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        video.srcObject = stream;
        await video.play();
      } catch {
        setError('ไม่สามารถเปิดกล้องได้ — ตรวจสอบสิทธิ์หรือลองเบราว์เซอร์อื่น');
        setCameraOn(false);
        return;
      }

      const tick = async () => {
        if (stopped) return;
        if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          try {
            const codes = await detector.detect(video);
            if (codes[0]?.rawValue) {
              const v = codes[0].rawValue;
              setLastRead(v);
              onDecodedRef.current(v);
              stopped = true;
              stream?.getTracks().forEach((t) => t.stop());
              video.srcObject = null;
              setCameraOn(false);
              return;
            }
          } catch {
            /* frame skip */
          }
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };

    void start();

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    };
  }, [cameraOn, supported]);

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold text-stone-700">สแกน QR PromptPay จากมือถือลูกค้า</p>
        <button
          type="button"
          onClick={() => setCameraOn((v) => !v)}
          disabled={!supported}
          className={cn(
            'flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition-colors',
            supported
              ? cameraOn
                ? 'bg-red-100 text-red-700'
                : 'bg-stone-900 text-white'
              : 'cursor-not-allowed bg-stone-200 text-stone-400'
          )}
        >
          {cameraOn ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
          {cameraOn ? 'ปิดกล้อง' : 'เปิดกล้อง'}
        </button>
      </div>

      {!supported && (
        <p className="text-xs text-amber-700">
          เบราว์เซอร์นี้ไม่มี BarcodeDetector — ใช้ Chrome หรือ Edge เพื่อสแกน หรือให้ลูกค้าสแกน QR ร้านด้านบน
        </p>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}

      {cameraOn && (
        <video ref={videoRef} className="aspect-video w-full rounded-xl bg-black object-cover" playsInline muted />
      )}

      {lastRead && (
        <p className="break-all rounded-lg bg-stone-100 p-2 text-[10px] text-stone-600">
          อ่านล่าสุด: {lastRead.slice(0, 120)}
          {lastRead.length > 120 ? '…' : ''}
        </p>
      )}
    </div>
  );
};
