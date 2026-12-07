import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Hand } from 'lucide-react';
import { GestureType } from '../types/jarvis';

interface GestureCameraProps {
  onGesture: (gesture: GestureType, coords: { x: number; y: number } | null) => void;
  activeGesture: GestureType;
}

const GESTURE_LABELS: Record<GestureType, string> = {
  none: 'No active gesture',
  open_palm: 'Open Palm · Expand Hologram',
  pinch: 'Pinch · Confirm / Select',
  fist: 'Closed Fist · Lock & Mute',
  swipe_left: 'Swipe Left · Previous Module',
  swipe_right: 'Swipe Right · Next Module',
  point: 'Index Point · Rotate Spatial Core',
  peace: 'Two-Finger Peace · Toggle Lights',
};

export function GestureCamera({ onGesture, activeGesture }: GestureCameraProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [trackingEngine, setTrackingEngine] = useState<'idle' | 'mediapipe' | 'offline_optical'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);

  const onGestureRef = useRef(onGesture);
  onGestureRef.current = onGesture;

  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const lastSwipeAtRef = useRef<number>(0);
  const prevWristXRef = useRef<number | null>(null);
  const prevFrameRef = useRef<Uint8ClampedArray | null>(null);

  const stopCamera = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setTrackingEngine('idle');
    onGestureRef.current('none', null);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: 320, height: 240 },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);

      // Attempt local/MediaPipe 21-point hand landmark model; fall back cleanly to offline optical centroid tracker
      let landmarker: {
        detectForVideo: (video: HTMLVideoElement, timestamp: number) => { landmarks?: Array<Array<{ x: number; y: number; z: number }>> };
      } | null = null;

      try {
        const vision = await import('@mediapipe/tasks-vision');
        const fileset = await vision.FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm'
        );
        landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
        });
        setTrackingEngine('mediapipe');
      } catch {
        setTrackingEngine('offline_optical');
      }

      const offscreen = document.createElement('canvas');
      offscreen.width = 96;
      offscreen.height = 72;
      const offCtx = offscreen.getContext('2d', { willReadFrequently: true });

      const loop = () => {
        const video = videoRef.current;
        const overlay = canvasRef.current;
        if (!video || !overlay || !streamRef.current) return;

        const ctx = overlay.getContext('2d');
        if (video.readyState >= 2 && ctx) {
          overlay.width = video.videoWidth || 320;
          overlay.height = video.videoHeight || 240;
          ctx.clearRect(0, 0, overlay.width, overlay.height);

          if (landmarker) {
            try {
              const res = landmarker.detectForVideo(video, performance.now());
              const hand = res.landmarks?.[0];
              if (hand && hand.length === 21) {
                drawSkeleton(ctx, hand, overlay.width, overlay.height);
                const wristX = 1 - hand[0].x;
                const wristY = hand[0].y;
                const classified = classifyMediaPipeHand(
                  hand,
                  prevWristXRef.current,
                  lastSwipeAtRef.current
                );
                if (classified === 'swipe_left' || classified === 'swipe_right') {
                  lastSwipeAtRef.current = performance.now();
                }
                prevWristXRef.current = wristX;
                onGestureRef.current(classified, { x: wristX, y: wristY });
              } else {
                prevWristXRef.current = null;
                onGestureRef.current('none', null);
              }
            } catch {
              // fallback on error
            }
          } else if (offCtx) {
            // Pure offline motion centroid gesture detection
            offCtx.drawImage(video, 0, 0, offscreen.width, offscreen.height);
            const frame = offCtx.getImageData(0, 0, offscreen.width, offscreen.height).data;
            if (prevFrameRef.current) {
              let sumX = 0;
              let sumY = 0;
              let count = 0;
              for (let y = 0; y < offscreen.height; y++) {
                for (let x = 0; x < offscreen.width; x++) {
                  const idx = (y * offscreen.width + x) * 4;
                  const diff =
                    Math.abs(frame[idx] - prevFrameRef.current[idx]) +
                    Math.abs(frame[idx + 1] - prevFrameRef.current[idx + 1]) +
                    Math.abs(frame[idx + 2] - prevFrameRef.current[idx + 2]);
                  if (diff > 68) {
                    sumX += offscreen.width - x; // mirrored
                    sumY += y;
                    count++;
                  }
                }
              }

              if (count > 25) {
                const cx = sumX / count / offscreen.width;
                const cy = sumY / count / offscreen.height;
                ctx.strokeStyle = '#06B6D4';
                ctx.lineWidth = 2;
                ctx.strokeRect(
                  cx * overlay.width - 28,
                  cy * overlay.height - 28,
                  56,
                  56
                );

                const now = performance.now();
                let detected: GestureType = count > 450 ? 'open_palm' : 'point';
                if (prevWristXRef.current !== null && now - lastSwipeAtRef.current > 900) {
                  const dx = cx - prevWristXRef.current;
                  if (dx > 0.22) {
                    detected = 'swipe_right';
                    lastSwipeAtRef.current = now;
                  } else if (dx < -0.22) {
                    detected = 'swipe_left';
                    lastSwipeAtRef.current = now;
                  }
                }
                prevWristXRef.current = cx;
                onGestureRef.current(detected, { x: cx, y: cy });
              } else {
                onGestureRef.current('none', null);
              }
            }
            prevFrameRef.current = new Uint8ClampedArray(frame);
          }
        }
        rafRef.current = requestAnimationFrame(loop);
      };

      rafRef.current = requestAnimationFrame(loop);
    } catch {
      setCameraError('Camera access denied or no webcam found. Use manual gesture triggers below.');
      setCameraActive(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const quickGestures: Array<{ id: GestureType; label: string }> = [
    { id: 'open_palm', label: 'Expand Palm' },
    { id: 'pinch', label: 'Pinch Select' },
    { id: 'peace', label: 'Toggle Lights' },
    { id: 'fist', label: 'Fist Lock' },
    { id: 'swipe_left', label: 'Swipe Left' },
    { id: 'swipe_right', label: 'Swipe Right' },
  ];

  return (
    <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">Spatial Hand Gesture Sensor</h3>
          <p className="text-xs text-slate-400">
            {cameraActive
              ? trackingEngine === 'mediapipe'
                ? '21-Point Landmark Tracking Active'
                : 'Offline Optical Motion Tracking Active'
              : 'Webcam off · Manual gesture trigger ready'}
          </p>
        </div>
        <button
          onClick={cameraActive ? stopCamera : startCamera}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
            cameraActive
              ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25'
              : 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25'
          }`}
        >
          {cameraActive ? <CameraOff className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
          {cameraActive ? 'Disable Camera' : 'Enable Camera'}
        </button>
      </div>

      <div className="relative aspect-[4/3] w-full rounded-lg overflow-hidden bg-[#050810] border border-slate-800">
        <video
          ref={videoRef}
          muted
          playsInline
          className={`w-full h-full object-cover -scale-x-100 ${cameraActive ? 'opacity-80' : 'opacity-0'}`}
        />
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none"
        />
        {!cameraActive && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
            <Hand className="w-7 h-7 text-cyan-400/70 mb-2" />
            <p className="text-xs text-slate-400 max-w-[220px]">
              Enable camera for live air-gesture control, or tap a spatial gesture below.
            </p>
          </div>
        )}
      </div>

      {cameraError && (
        <p className="text-xs text-amber-300 leading-relaxed">{cameraError}</p>
      )}

      <div className="text-xs text-cyan-300 font-medium truncate">
        {GESTURE_LABELS[activeGesture]}
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {quickGestures.map((g) => (
          <button
            key={g.id}
            onClick={() => onGesture(g.id, null)}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium text-left transition-colors whitespace-nowrap truncate border ${
              activeGesture === g.id
                ? 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40'
                : 'bg-slate-900/70 text-slate-300 border-slate-800 hover:border-slate-700'
            }`}
          >
            {g.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  landmarks: Array<{ x: number; y: number }>,
  w: number,
  h: number
) {
  const connections = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17],
  ];
  ctx.strokeStyle = 'rgba(6, 182, 212, 0.85)';
  ctx.lineWidth = 2;
  for (const [a, b] of connections) {
    ctx.beginPath();
    ctx.moveTo((1 - landmarks[a].x) * w, landmarks[a].y * h);
    ctx.lineTo((1 - landmarks[b].x) * w, landmarks[b].y * h);
    ctx.stroke();
  }
  ctx.fillStyle = '#F59E0B';
  for (const pt of landmarks) {
    ctx.beginPath();
    ctx.arc((1 - pt.x) * w, pt.y * h, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function classifyMediaPipeHand(
  lm: Array<{ x: number; y: number }>,
  prevWristX: number | null,
  lastSwipeAt: number
): GestureType {
  const wristX = 1 - lm[0].x;
  const now = performance.now();
  if (prevWristX !== null && now - lastSwipeAt > 900) {
    const dx = wristX - prevWristX;
    if (dx > 0.14) return 'swipe_right';
    if (dx < -0.14) return 'swipe_left';
  }

  const indexUp = lm[8].y < lm[6].y;
  const middleUp = lm[12].y < lm[10].y;
  const ringUp = lm[16].y < lm[14].y;
  const pinkyUp = lm[20].y < lm[18].y;

  const pinchDist = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y);
  if (pinchDist < 0.055) return 'pinch';

  const extendedCount = [indexUp, middleUp, ringUp, pinkyUp].filter(Boolean).length;
  if (extendedCount === 0) return 'fist';
  if (indexUp && middleUp && !ringUp && !pinkyUp) return 'peace';
  if (indexUp && !middleUp && !ringUp && !pinkyUp) return 'point';
  if (extendedCount >= 4) return 'open_palm';

  return 'point';
}
