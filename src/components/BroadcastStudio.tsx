import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Copy,
  Download,
  ExternalLink,
  Film,
  FlipHorizontal2,
  Images,
  LayoutGrid,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  PauseCircle,
  PictureInPicture2,
  Radio,
  Square,
  Tv,
  Type,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  ChatMessage,
  ReactionEvent,
  ReactionKind,
  SceneMode,
  StreamSummary,
  StudioPreset,
} from '../types/stream';
import {
  ICE_SERVERS,
  STREAM_CATEGORIES,
  STUDIO_STANDBY_IMAGE,
  formatDuration,
  getWebSocketUrl,
} from '../lib/rtc';
import { LiveChatPanel } from './LiveChatPanel';

interface BroadcastStudioProps {
  initialPreset: StudioPreset | null;
  onLiveStateChange: (isLive: boolean) => void;
  onOpenViewerPreview: (streamId: string) => void;
}

interface PeerRecord {
  pc: RTCPeerConnection;
  pendingCandidates: RTCIceCandidateInit[];
}

function drawContained(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  mirror = false
) {
  if (srcW <= 0 || srcH <= 0) return;
  const scale = Math.min(dw / srcW, dh / srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  const x = dx + (dw - w) / 2;
  const y = dy + (dh - h) / 2;

  ctx.save();
  if (mirror) {
    ctx.translate(x + w, y);
    ctx.scale(-1, 1);
    ctx.drawImage(source, 0, 0, w, h);
  } else {
    ctx.drawImage(source, x, y, w, h);
  }
  ctx.restore();
}

function drawCovered(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  mirror = false
) {
  if (srcW <= 0 || srcH <= 0) return;
  const scale = Math.max(dw / srcW, dh / srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  const x = dx + (dw - w) / 2;
  const y = dy + (dh - h) / 2;

  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, dw, dh);
  ctx.clip();
  if (mirror) {
    ctx.translate(x + w, y);
    ctx.scale(-1, 1);
    ctx.drawImage(source, 0, 0, w, h);
  } else {
    ctx.drawImage(source, x, y, w, h);
  }
  ctx.restore();
}

export function BroadcastStudio({
  initialPreset,
  onLiveStateChange,
  onOpenViewerPreview,
}: BroadcastStudioProps) {
  const [title, setTitle] = useState(
    initialPreset?.title || 'Transmisión en directo desde Onda Vivo'
  );
  const [hostName, setHostName] = useState(initialPreset?.hostName || 'Anfitrión');
  const [category, setCategory] = useState(initialPreset?.category || 'General');
  const [resolution, setResolution] = useState<'720p' | '1080p'>('720p');

  const [sceneMode, setSceneMode] = useState<SceneMode>('camera');
  const [mirrorCamera, setMirrorCamera] = useState(true);
  const [showLowerThird, setShowLowerThird] = useState(false);
  const [lowerThirdName, setLowerThirdName] = useState(
    initialPreset?.lowerThirdName || 'Anfitrión en estudio'
  );
  const [lowerThirdRole, setLowerThirdRole] = useState(
    initialPreset?.lowerThirdRole || 'Directo interactivo'
  );

  const [camActive, setCamActive] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [screenActive, setScreenActive] = useState(false);
  const [testSignalActive, setTestSignalActive] = useState(false);
  const [localVideoName, setLocalVideoName] = useState<string | null>(null);
  const [monitorLocalVideoAudio, setMonitorLocalVideoAudio] = useState(true);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [screenPolicyBlocked, setScreenPolicyBlocked] = useState(false);
  const [slides, setSlides] = useState<{ name: string; url: string }[]>([]);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);

  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState('');
  const [selectedAudioId, setSelectedAudioId] = useState('');
  const [micLevel, setMicLevel] = useState(0);

  const [isLive, setIsLive] = useState(false);
  const [liveStream, setLiveStream] = useState<StreamSummary | null>(null);
  const [viewerCount, setViewerCount] = useState(0);
  const [elapsedText, setElapsedText] = useState('00:00');
  const [copiedLink, setCopiedLink] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pinnedMessage, setPinnedMessage] = useState<ChatMessage | null>(null);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);

  // Refs for compositor loop & WebRTC
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const standbyImgRef = useRef<HTMLImageElement | null>(null);

  const camStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const localFileUrlRef = useRef<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const micGainRef = useRef<GainNode | null>(null);
  const micSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const screenAudioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const localVideoAudioSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const localMonitorGainRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const peersRef = useRef<Map<string, PeerRecord>>(new Map());
  const outgoingStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  // Mutable state refs for 30fps compositor
  const sceneModeRef = useRef(sceneMode);
  const mirrorRef = useRef(mirrorCamera);
  const showLowerThirdRef = useRef(showLowerThird);
  const lowerThirdNameRef = useRef(lowerThirdName);
  const lowerThirdRoleRef = useRef(lowerThirdRole);
  const titleRef = useRef(title);
  const camActiveRef = useRef(camActive);
  const screenActiveRef = useRef(screenActive);
  const testSignalRef = useRef(testSignalActive);
  const localVideoActiveRef = useRef(false);
  const micLevelRef = useRef(0);
  const slideImageElementsRef = useRef<HTMLImageElement[]>([]);
  const activeSlideIndexRef = useRef(0);

  useEffect(() => {
    sceneModeRef.current = sceneMode;
  }, [sceneMode]);
  useEffect(() => {
    mirrorRef.current = mirrorCamera;
  }, [mirrorCamera]);
  useEffect(() => {
    showLowerThirdRef.current = showLowerThird;
  }, [showLowerThird]);
  useEffect(() => {
    lowerThirdNameRef.current = lowerThirdName;
  }, [lowerThirdName]);
  useEffect(() => {
    lowerThirdRoleRef.current = lowerThirdRole;
  }, [lowerThirdRole]);
  useEffect(() => {
    titleRef.current = title;
  }, [title]);
  useEffect(() => {
    camActiveRef.current = camActive;
  }, [camActive]);
  useEffect(() => {
    screenActiveRef.current = screenActive;
  }, [screenActive]);
  useEffect(() => {
    testSignalRef.current = testSignalActive;
  }, [testSignalActive]);

  useEffect(() => {
    if (initialPreset) {
      setTitle(initialPreset.title);
      setHostName(initialPreset.hostName);
      setCategory(initialPreset.category);
      setLowerThirdName(initialPreset.lowerThirdName);
      setLowerThirdRole(initialPreset.lowerThirdRole);
    }
  }, [initialPreset]);

  // Check if iframe Permissions-Policy blocks display-capture proactively
  useEffect(() => {
    try {
      const doc = document as unknown as {
        permissionsPolicy?: { allowsFeature?: (feature: string) => boolean };
        featurePolicy?: { allowsFeature?: (feature: string) => boolean };
      };
      const policy = doc.permissionsPolicy || doc.featurePolicy;
      if (policy?.allowsFeature && !policy.allowsFeature('display-capture')) {
        setScreenPolicyBlocked(true);
      }
    } catch {
      // Ignore policy inspection errors
    }
  }, []);

  useEffect(() => {
    activeSlideIndexRef.current = activeSlideIndex;
  }, [activeSlideIndex]);

  // Preload standby image
  useEffect(() => {
    const img = new Image();
    img.src = STUDIO_STANDBY_IMAGE;
    standbyImgRef.current = img;
  }, []);

  // Ensure AudioContext and mixed destination
  const ensureAudioPipeline = useCallback(() => {
    if (!audioCtxRef.current) {
      const ctx = new AudioContext();
      const dest = ctx.createMediaStreamDestination();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;

      // Silent carrier keeps audio track active for WebRTC viewers at all times
      const osc = ctx.createOscillator();
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      osc.connect(silentGain);
      silentGain.connect(dest);
      osc.start();

      audioCtxRef.current = ctx;
      audioDestRef.current = dest;
      analyserRef.current = analyser;
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume();
    }
    return {
      ctx: audioCtxRef.current,
      dest: audioDestRef.current!,
      analyser: analyserRef.current!,
    };
  }, []);

  // Enumerate devices
  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setVideoDevices(devices.filter((d) => d.kind === 'videoinput'));
      setAudioDevices(devices.filter((d) => d.kind === 'audioinput'));
    } catch {
      // Ignore enumeration errors before permission
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  // Audio VU meter loop (reacts to mic, screen audio, and local video audio)
  useEffect(() => {
    let rafId = 0;
    const data = new Uint8Array(128);

    const tick = () => {
      const hasAudioSource = micActive || screenActive || Boolean(localVideoName);
      if (analyserRef.current && hasAudioSource) {
        analyserRef.current.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const val = (data[i] - 128) / 128;
          sum += val * val;
        }
        const rms = Math.sqrt(sum / data.length);
        const pct = Math.min(100, Math.round(rms * 260));
        micLevelRef.current = pct;
        setMicLevel(pct);
      } else {
        micLevelRef.current = 0;
        setMicLevel(0);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [micActive, screenActive, localVideoName]);

  // Update live timer
  useEffect(() => {
    if (!isLive || !liveStream) {
      setElapsedText('00:00');
      return;
    }
    const timer = setInterval(() => {
      setElapsedText(formatDuration(liveStream.startedAt));
    }, 1000);
    return () => clearInterval(timer);
  }, [isLive, liveStream]);

  // Canvas 30fps compositor loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = resolution === '1080p' ? 1920 : 1280;
    const height = resolution === '1080p' ? 1080 : 720;
    canvas.width = width;
    canvas.height = height;

    let frameTick = 0;

    const drawTestPattern = (dx: number, dy: number, dw: number, dh: number) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(dx, dy, dw, dh);
      ctx.clip();

      const grad = ctx.createLinearGradient(dx, dy, dx + dw, dy + dh);
      grad.addColorStop(0, '#0F172A');
      grad.addColorStop(1, '#1E1B2E');
      ctx.fillStyle = grad;
      ctx.fillRect(dx, dy, dw, dh);

      // Subtle architectural grid
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1;
      const step = Math.max(40, Math.round(dw / 16));
      for (let gx = dx; gx < dx + dw; gx += step) {
        ctx.beginPath();
        ctx.moveTo(gx, dy);
        ctx.lineTo(gx, dy + dh);
        ctx.stroke();
      }
      for (let gy = dy; gy < dy + dh; gy += step) {
        ctx.beginPath();
        ctx.moveTo(dx, gy);
        ctx.lineTo(dx + dw, gy);
        ctx.stroke();
      }

      // Animated audio/studio waveform
      const centerY = dy + dh * 0.56;
      const barCount = 36;
      const barAreaW = dw * 0.52;
      const startX = dx + (dw - barAreaW) / 2;
      const barW = (barAreaW / barCount) * 0.58;
      const gap = barAreaW / barCount;

      for (let i = 0; i < barCount; i += 1) {
        const wave =
          Math.sin(frameTick * 0.08 + i * 0.45) * 0.5 +
          Math.cos(frameTick * 0.05 - i * 0.25) * 0.5;
        const boost = 1 + micLevelRef.current * 0.025;
        const bh = Math.max(10, Math.abs(wave) * (dh * 0.16) * boost);
        ctx.fillStyle = i % 6 === 0 ? '#F43F5E' : 'rgba(248,250,252,0.72)';
        ctx.fillRect(startX + i * gap, centerY - bh / 2, barW, bh);
      }

      // Live studio clock readout
      const nowStr = new Date().toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      ctx.fillStyle = '#F8FAFC';
      ctx.font = `600 ${Math.round(dh * 0.042)}px "Outfit", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('SEÑAL DE ESTUDIO EN DIRECTO', dx + dw / 2, dy + dh * 0.34);

      ctx.fillStyle = 'rgba(203,213,225,0.85)';
      ctx.font = `500 ${Math.round(dh * 0.028)}px "JetBrains Mono", monospace`;
      ctx.fillText(nowStr, dx + dw / 2, dy + dh * 0.41);

      ctx.restore();
    };

    const getPrimaryCameraSource = (): {
      kind: 'video' | 'test' | 'none';
      el: HTMLVideoElement | null;
      mirror: boolean;
    } => {
      const localEl = localVideoRef.current;
      if (localVideoActiveRef.current && localEl && localEl.readyState >= 2) {
        return { kind: 'video', el: localEl, mirror: false };
      }
      const camEl = camVideoRef.current;
      if (camActiveRef.current && camEl && camEl.readyState >= 2) {
        return { kind: 'video', el: camEl, mirror: mirrorRef.current };
      }
      if (testSignalRef.current) {
        return { kind: 'test', el: null, mirror: false };
      }
      return { kind: 'none', el: null, mirror: false };
    };

    const drawCameraInto = (dx: number, dy: number, dw: number, dh: number, cover = true) => {
      const src = getPrimaryCameraSource();
      if (src.kind === 'video' && src.el) {
        if (cover) {
          drawCovered(ctx, src.el, src.el.videoWidth, src.el.videoHeight, dx, dy, dw, dh, src.mirror);
        } else {
          drawContained(ctx, src.el, src.el.videoWidth, src.el.videoHeight, dx, dy, dw, dh, src.mirror);
        }
      } else if (src.kind === 'test') {
        drawTestPattern(dx, dy, dw, dh);
      } else {
        ctx.fillStyle = '#111622';
        ctx.fillRect(dx, dy, dw, dh);
        ctx.fillStyle = '#94A3B8';
        ctx.font = `500 ${Math.round(dh * 0.032)}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(
          'Activa tu cámara, comparte pantalla o inicia la señal de prueba',
          dx + dw / 2,
          dy + dh / 2
        );
      }
    };

    const drawScreenInto = (dx: number, dy: number, dw: number, dh: number) => {
      const screenEl = screenVideoRef.current;
      const slideImg = slideImageElementsRef.current[activeSlideIndexRef.current];
      if (screenActiveRef.current && screenEl && screenEl.readyState >= 2) {
        ctx.fillStyle = '#090C12';
        ctx.fillRect(dx, dy, dw, dh);
        drawContained(ctx, screenEl, screenEl.videoWidth, screenEl.videoHeight, dx, dy, dw, dh, false);
      } else if (slideImg && slideImg.complete && slideImg.naturalWidth > 0) {
        ctx.fillStyle = '#090C12';
        ctx.fillRect(dx, dy, dw, dh);
        drawContained(ctx, slideImg, slideImg.naturalWidth, slideImg.naturalHeight, dx, dy, dw, dh, false);
      } else {
        ctx.fillStyle = '#111622';
        ctx.fillRect(dx, dy, dw, dh);
        ctx.fillStyle = '#94A3B8';
        ctx.font = `500 ${Math.round(dh * 0.03)}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('Comparte una pantalla o carga diapositivas para esta escena', dx + dw / 2, dy + dh / 2);
      }
    };

    const renderFrame = () => {
      frameTick += 1;
      ctx.fillStyle = '#0B0E14';
      ctx.fillRect(0, 0, width, height);

      const mode = sceneModeRef.current;

      if (mode === 'camera') {
        drawCameraInto(0, 0, width, height, true);
      } else if (mode === 'screen') {
        drawScreenInto(0, 0, width, height);
      } else if (mode === 'pip') {
        drawScreenInto(0, 0, width, height);
        const pipW = Math.round(width * 0.24);
        const pipH = Math.round((pipW * 9) / 16);
        const pad = Math.round(width * 0.025);
        const px = width - pipW - pad;
        const py = height - pipH - pad;

        ctx.save();
        ctx.fillStyle = '#0B0E14';
        ctx.fillRect(px - 2, py - 2, pipW + 4, pipH + 4);
        drawCameraInto(px, py, pipW, pipH, true);
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 2;
        ctx.strokeRect(px, py, pipW, pipH);
        ctx.restore();
      } else if (mode === 'split') {
        ctx.fillStyle = '#0E121B';
        ctx.fillRect(0, 0, width, height);
        const pad = Math.round(width * 0.025);
        const gap = Math.round(width * 0.02);
        const leftW = Math.round((width - pad * 2 - gap) * 0.64);
        const rightW = width - pad * 2 - gap - leftW;
        const boxH = Math.round(height - pad * 2);

        drawScreenInto(pad, pad, leftW, boxH);
        drawCameraInto(pad + leftW + gap, pad, rightW, boxH, true);

        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 2;
        ctx.strokeRect(pad, pad, leftW, boxH);
        ctx.strokeRect(pad + leftW + gap, pad, rightW, boxH);
      } else if (mode === 'pause') {
        const img = standbyImgRef.current;
        if (img && img.complete && img.naturalWidth > 0) {
          drawCovered(ctx, img, img.naturalWidth, img.naturalHeight, 0, 0, width, height, false);
        }
        ctx.fillStyle = 'rgba(11, 14, 20, 0.72)';
        ctx.fillRect(0, 0, width, height);

        ctx.textAlign = 'center';
        ctx.fillStyle = '#F43F5E';
        ctx.font = `600 ${Math.round(height * 0.028)}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText('PAUSA EN ESTUDIO', width / 2, height * 0.43);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = `600 ${Math.round(height * 0.062)}px "Outfit", sans-serif`;
        ctx.fillText('Volvemos enseguida', width / 2, height * 0.52);

        ctx.fillStyle = '#CBD5E1';
        ctx.font = `400 ${Math.round(height * 0.028)}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(titleRef.current.slice(0, 68), width / 2, height * 0.60);
      }

      // Lower third broadcast overlay
      if (showLowerThirdRef.current && mode !== 'pause') {
        const barX = Math.round(width * 0.035);
        const barH = Math.round(height * 0.11);
        const barY = height - barH - Math.round(height * 0.045);
        const barW = Math.min(Math.round(width * 0.44), 560);

        ctx.save();
        ctx.fillStyle = 'rgba(11, 14, 20, 0.86)';
        ctx.fillRect(barX, barY, barW, barH);
        ctx.fillStyle = '#E11D48';
        ctx.fillRect(barX, barY, 5, barH);

        ctx.textAlign = 'left';
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `600 ${Math.round(height * 0.032)}px "Outfit", sans-serif`;
        ctx.fillText(lowerThirdNameRef.current.slice(0, 38), barX + 20, barY + barH * 0.45);

        ctx.fillStyle = '#CBD5E1';
        ctx.font = `400 ${Math.round(height * 0.022)}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(lowerThirdRoleRef.current.slice(0, 52), barX + 20, barY + barH * 0.78);
        ctx.restore();
      }
    };

    const interval = setInterval(renderFrame, 1000 / 30);
    renderFrame();
    return () => clearInterval(interval);
  }, [resolution]);

  // Toggle Camera
  const toggleCamera = async (overrideDeviceId?: string) => {
    setMediaError(null);
    if (camActive && !overrideDeviceId) {
      camStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
      if (camVideoRef.current) camVideoRef.current.srcObject = null;
      setCamActive(false);
      return;
    }

    try {
      const videoConstraint: MediaTrackConstraints = {
        width: { ideal: resolution === '1080p' ? 1920 : 1280 },
        height: { ideal: resolution === '1080p' ? 1080 : 720 },
      };
      if (overrideDeviceId || selectedVideoId) {
        videoConstraint.deviceId = { exact: overrideDeviceId || selectedVideoId };
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraint,
        audio: false,
      });

      camStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
      camStreamRef.current = stream;

      if (camVideoRef.current) {
        camVideoRef.current.srcObject = stream;
        await camVideoRef.current.play().catch(() => undefined);
      }

      const activeTrack = stream.getVideoTracks()[0];
      const settings = activeTrack?.getSettings();
      if (settings?.deviceId) {
        setSelectedVideoId(settings.deviceId);
      }
      setCamActive(true);
      setTestSignalActive(false);
      localVideoRef.current?.pause();
      localVideoActiveRef.current = false;
      setLocalVideoName(null);
      await refreshDevices();
    } catch {
      setMediaError(
        'No se pudo acceder a la cámara. Verifica permisos o usa "Señal de prueba" / "Compartir pantalla".'
      );
    }
  };

  // Toggle Microphone
  const toggleMicrophone = async (overrideDeviceId?: string) => {
    setMediaError(null);
    if (micActive && !overrideDeviceId) {
      if (micGainRef.current) {
        micGainRef.current.gain.value = 0;
      }
      micSourceRef.current?.mediaStream.getAudioTracks().forEach((t) => t.stop());
      micSourceRef.current?.disconnect();
      micSourceRef.current = null;
      setMicActive(false);
      return;
    }

    try {
      const { ctx, dest, analyser } = ensureAudioPipeline();
      const audioConstraint: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };
      if (overrideDeviceId || selectedAudioId) {
        audioConstraint.deviceId = { exact: overrideDeviceId || selectedAudioId };
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraint,
        video: false,
      });

      micSourceRef.current?.mediaStream.getAudioTracks().forEach((t) => t.stop());
      micSourceRef.current?.disconnect();

      const source = ctx.createMediaStreamSource(stream);
      const gain = ctx.createGain();
      gain.gain.value = 1;
      source.connect(gain);
      gain.connect(analyser);
      gain.connect(dest);

      micSourceRef.current = source;
      micGainRef.current = gain;

      const trackSettings = stream.getAudioTracks()[0]?.getSettings();
      if (trackSettings?.deviceId) {
        setSelectedAudioId(trackSettings.deviceId);
      }

      setMicActive(true);
      await refreshDevices();
    } catch {
      setMediaError('No se pudo acceder al micrófono. Revisa los permisos del navegador.');
    }
  };

  // Toggle Screen Share
  const toggleScreenShare = async () => {
    setMediaError(null);
    setScreenPolicyBlocked(false);

    if (screenActive) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      screenAudioSourceRef.current?.disconnect();
      screenAudioSourceRef.current = null;
      if (screenVideoRef.current) screenVideoRef.current.srcObject = null;
      screenActiveRef.current = false;
      setScreenActive(false);
      if (sceneMode === 'screen' || sceneMode === 'pip' || sceneMode === 'split') {
        setSceneMode('camera');
      }
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenPolicyBlocked(true);
      setMediaError(
        'Tu navegador o esta vista integrada no permite capturar pantalla aquí. Ábrelo en una pestaña nueva para compartir pantalla.'
      );
      return;
    }

    const startedAt = performance.now();
    let stream: MediaStream | null = null;

    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });
    } catch (firstErr: unknown) {
      const msg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
      const name = firstErr instanceof Error ? firstErr.name : '';
      const elapsedMs = performance.now() - startedAt;

      const isPolicyBlocked =
        name === 'SecurityError' ||
        msg.includes('policy') ||
        msg.includes('disallowed') ||
        (name === 'NotAllowedError' && elapsedMs < 180);

      if (isPolicyBlocked) {
        setScreenPolicyBlocked(true);
        setMediaError(
          'El marco integrado donde se ejecuta la vista previa bloquea la captura de pantalla del sistema. Abre el estudio en una pestaña nueva o usa Diapositivas.'
        );
        return;
      }

      if (name === 'OverconstrainedError' || name === 'NotSupportedError' || name === 'TypeError') {
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: false,
          });
        } catch {
          setMediaError('No se pudo iniciar la captura de pantalla.');
          return;
        }
      } else if (name === 'NotAllowedError' || name === 'AbortError') {
        setMediaError('Selección de pantalla cancelada.');
        return;
      } else {
        setMediaError('No se pudo iniciar la captura de pantalla en este navegador.');
        return;
      }
    }

    if (!stream) return;

    screenStreamRef.current = stream;
    const screenEl = screenVideoRef.current;
    if (screenEl) {
      screenEl.srcObject = stream;
      await new Promise<void>((resolve) => {
        if (screenEl.readyState >= 1) {
          resolve();
          return;
        }
        const onMeta = () => {
          screenEl.removeEventListener('loadedmetadata', onMeta);
          resolve();
        };
        screenEl.addEventListener('loadedmetadata', onMeta);
        setTimeout(resolve, 600);
      });
      await screenEl.play().catch(() => undefined);
    }

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length > 0) {
      const { ctx, dest, analyser } = ensureAudioPipeline();
      const audioOnlyStream = new MediaStream(audioTracks);
      const src = ctx.createMediaStreamSource(audioOnlyStream);
      src.connect(dest);
      src.connect(analyser);
      screenAudioSourceRef.current = src;
    }

    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.onended = () => {
        screenAudioSourceRef.current?.disconnect();
        screenAudioSourceRef.current = null;
        screenStreamRef.current = null;
        if (screenVideoRef.current) screenVideoRef.current.srcObject = null;
        screenActiveRef.current = false;
        setScreenActive(false);
        setSceneMode((prev) =>
          prev === 'screen' || prev === 'pip' || prev === 'split' ? 'camera' : prev
        );
      };
    }

    screenActiveRef.current = true;
    setScreenActive(true);
    setSceneMode(camActive || testSignalActive || Boolean(localVideoName) ? 'pip' : 'screen');
  };

  // Toggle studio test signal
  const toggleTestSignal = () => {
    setMediaError(null);
    const next = !testSignalActive;
    setTestSignalActive(next);
    if (next) {
      camStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
      setCamActive(false);
      localVideoRef.current?.pause();
      localVideoActiveRef.current = false;
      setLocalVideoName(null);
      if (sceneMode === 'pause') setSceneMode('camera');
    }
  };

  // Load local video file as source and route its audio to broadcast + speakers
  const handleLocalVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const videoEl = localVideoRef.current;
    if (!file || !videoEl) return;
    setMediaError(null);

    const { ctx, dest, analyser } = ensureAudioPipeline();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => undefined);
    }

    if (!localVideoAudioSourceRef.current) {
      const mediaSource = ctx.createMediaElementSource(videoEl);
      const streamGain = ctx.createGain();
      streamGain.gain.value = 1;

      const monitorGain = ctx.createGain();
      monitorGain.gain.value = monitorLocalVideoAudio ? 1 : 0;

      mediaSource.connect(streamGain);
      streamGain.connect(dest);
      streamGain.connect(analyser);
      streamGain.connect(monitorGain);
      monitorGain.connect(ctx.destination);

      localVideoAudioSourceRef.current = mediaSource;
      localMonitorGainRef.current = monitorGain;
    }

    if (localFileUrlRef.current) {
      URL.revokeObjectURL(localFileUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    localFileUrlRef.current = url;
    videoEl.src = url;
    videoEl.loop = true;
    videoEl.muted = false;
    videoEl.volume = 1;

    try {
      await videoEl.play();
      localVideoActiveRef.current = true;
      setLocalVideoName(file.name);
      setTestSignalActive(false);
      setSceneMode('camera');
    } catch {
      setMediaError('No se pudo reproducir el archivo de video seleccionado.');
    }
  };

  const toggleMonitorLocalVideoAudio = () => {
    const next = !monitorLocalVideoAudio;
    setMonitorLocalVideoAudio(next);
    if (localMonitorGainRef.current) {
      localMonitorGainRef.current.gain.value = next ? 1 : 0;
    }
  };

  // Load presentation slides / images into Screen channel
  const handleSlidesUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    slides.forEach((s) => URL.revokeObjectURL(s.url));
    const loadedSlides = files.map((file) => ({
      name: file.name,
      url: URL.createObjectURL(file),
    }));

    slideImageElementsRef.current = loadedSlides.map((s) => {
      const img = new Image();
      img.src = s.url;
      return img;
    });

    setSlides(loadedSlides);
    setActiveSlideIndex(0);
    activeSlideIndexRef.current = 0;

    if (!screenActive) {
      setSceneMode(camActive || testSignalActive || Boolean(localVideoName) ? 'pip' : 'screen');
    }
  };

  const clearSlides = () => {
    slides.forEach((s) => URL.revokeObjectURL(s.url));
    slideImageElementsRef.current = [];
    setSlides([]);
    setActiveSlideIndex(0);
    activeSlideIndexRef.current = 0;
  };

  // Build outgoing combined MediaStream
  const buildOutgoingStream = useCallback((): MediaStream => {
    const canvas = canvasRef.current;
    if (!canvas) {
      throw new Error('Canvas no disponible');
    }
    const { dest } = ensureAudioPipeline();
    const videoStream = canvas.captureStream(30);
    const combined = new MediaStream([
      ...videoStream.getVideoTracks(),
      ...dest.stream.getAudioTracks(),
    ]);
    outgoingStreamRef.current = combined;
    return combined;
  }, [ensureAudioPipeline]);

  // Create WebRTC offer for a viewer
  const createOfferForViewer = useCallback(
    async (viewerId: string) => {
      const ws = wsRef.current;
      const stream = outgoingStreamRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || !stream) return;

      const existing = peersRef.current.get(viewerId);
      if (existing) {
        existing.pc.close();
        peersRef.current.delete(viewerId);
      }

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      const record: PeerRecord = { pc, pendingCandidates: [] };
      peersRef.current.set(viewerId, record);

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      pc.onicecandidate = (event) => {
        if (event.candidate && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'rtc:ice-candidate',
              viewerId,
              candidate: event.candidate,
            })
          );
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          peersRef.current.delete(viewerId);
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      ws.send(
        JSON.stringify({
          type: 'rtc:offer',
          viewerId,
          sdp: offer,
        })
      );
    },
    []
  );

  // Start Live Broadcast
  const startBroadcast = () => {
    setMediaError(null);
    if (!camActive && !screenActive && !testSignalActive && !localVideoActiveRef.current) {
      // Automatically activate studio signal if user hits Go Live without selecting a camera
      setTestSignalActive(true);
      testSignalRef.current = true;
    }

    buildOutgoingStream();

    const ws = new WebSocket(getWebSocketUrl());
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'stream:create',
          title,
          hostName,
          category,
          resolution,
        })
      );
    };

    ws.onmessage = async (event) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(event.data as string) as Record<string, unknown>;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'stream:created': {
          const streamInfo = msg.stream as StreamSummary;
          setLiveStream(streamInfo);
          setIsLive(true);
          onLiveStateChange(true);
          setMessages((msg.chatHistory as ChatMessage[]) || []);
          setPinnedMessage((msg.pinnedMessage as ChatMessage | null) || null);
          setViewerCount(streamInfo.viewerCount);
          break;
        }

        case 'viewer:joined': {
          const viewerId = String(msg.viewerId || '');
          if (viewerId) {
            await createOfferForViewer(viewerId);
          }
          break;
        }

        case 'viewer:left': {
          const viewerId = String(msg.viewerId || '');
          const peer = peersRef.current.get(viewerId);
          if (peer) {
            peer.pc.close();
            peersRef.current.delete(viewerId);
          }
          break;
        }

        case 'viewer:count': {
          if (typeof msg.viewerCount === 'number') {
            setViewerCount(msg.viewerCount);
          }
          break;
        }

        case 'rtc:answer': {
          const viewerId = String(msg.viewerId || '');
          const peer = peersRef.current.get(viewerId);
          if (peer && msg.sdp) {
            await peer.pc.setRemoteDescription(
              new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit)
            );
            for (const candidate of peer.pendingCandidates) {
              await peer.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => undefined);
            }
            peer.pendingCandidates = [];
          }
          break;
        }

        case 'rtc:ice-candidate': {
          const viewerId = String(msg.viewerId || '');
          const peer = peersRef.current.get(viewerId);
          if (peer && msg.candidate) {
            const init = msg.candidate as RTCIceCandidateInit;
            if (peer.pc.remoteDescription) {
              await peer.pc.addIceCandidate(new RTCIceCandidate(init)).catch(() => undefined);
            } else {
              peer.pendingCandidates.push(init);
            }
          }
          break;
        }

        case 'chat:message': {
          const chatMsg = msg.message as ChatMessage;
          setMessages((prev) => {
            if (prev.some((m) => m.id === chatMsg.id)) return prev;
            return [...prev.slice(-99), chatMsg];
          });
          break;
        }

        case 'chat:pinned': {
          setPinnedMessage((msg.pinnedMessage as ChatMessage | null) || null);
          break;
        }

        case 'reaction:burst': {
          const reaction = msg.reaction as ReactionEvent;
          setReactions((prev) => [...prev.slice(-14), reaction]);
          setTimeout(() => {
            setReactions((prev) => prev.filter((r) => r.id !== reaction.id));
          }, 2300);
          break;
        }

        default:
          break;
      }
    };

    ws.onerror = () => {
      setMediaError('No se pudo conectar con el servidor de señalización en tiempo real.');
    };
  };

  // Stop Live Broadcast
  const stopBroadcast = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'stream:end' }));
      wsRef.current.close();
    }
    wsRef.current = null;

    for (const peer of peersRef.current.values()) {
      peer.pc.close();
    }
    peersRef.current.clear();

    setIsLive(false);
    setLiveStream(null);
    setViewerCount(0);
    onLiveStateChange(false);
  }, [onLiveStateChange]);

  // Send periodic canvas thumbnail while live so directory shows real preview
  useEffect(() => {
    if (!isLive) return;
    const sendThumb = () => {
      const canvas = canvasRef.current;
      const ws = wsRef.current;
      if (!canvas || !ws || ws.readyState !== WebSocket.OPEN) return;
      try {
        const thumbCanvas = document.createElement('canvas');
        thumbCanvas.width = 480;
        thumbCanvas.height = 270;
        const tCtx = thumbCanvas.getContext('2d');
        if (tCtx) {
          tCtx.drawImage(canvas, 0, 0, 480, 270);
          const dataUrl = thumbCanvas.toDataURL('image/jpeg', 0.55);
          ws.send(JSON.stringify({ type: 'stream:update', thumbnail: dataUrl }));
        }
      } catch {
        // Ignore snapshot errors
      }
    };

    const initialTimer = setTimeout(sendThumb, 1200);
    const interval = setInterval(sendThumb, 10000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [isLive]);

  // Sync live metadata changes when editing while live
  useEffect(() => {
    if (!isLive || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    const timer = setTimeout(() => {
      wsRef.current?.send(
        JSON.stringify({
          type: 'stream:update',
          title,
          hostName,
          category,
        })
      );
    }, 350);
    return () => clearTimeout(timer);
  }, [isLive, title, hostName, category]);

  // Local Recording (MediaRecorder)
  const toggleRecording = () => {
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
      setRecordedUrl(null);
    }

    const stream = outgoingStreamRef.current || buildOutgoingStream();
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : 'video/webm';

    try {
      const recorder = new MediaRecorder(stream, { mimeType });
      recordedChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        const url = URL.createObjectURL(blob);
        setRecordedUrl(url);
      };
      recorder.start(1000);
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
    } catch {
      setMediaError('Tu navegador no admite la grabación directa en WebM.');
    }
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'stream:end' }));
        wsRef.current.close();
      }
      for (const peer of peersRef.current.values()) {
        peer.pc.close();
      }
      peersRef.current.clear();
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      micSourceRef.current?.mediaStream.getAudioTracks().forEach((t) => t.stop());
      if (localFileUrlRef.current) URL.revokeObjectURL(localFileUrlRef.current);
      if (audioCtxRef.current) void audioCtxRef.current.close();
    };
  }, []);

  const shareUrl = liveStream
    ? `${window.location.origin}/?stream=${liveStream.id}`
    : '';

  const copyShareLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const sendChatMessage = (text: string) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'chat:send', sender: hostName, text }));
  };

  const pinChatMessage = (messageId: string | null) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'chat:pin', messageId }));
  };

  const sendReaction = (kind: ReactionKind) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: 'reaction:send', kind, sender: hostName }));
  };

  return (
    <div className="mx-auto max-w-[1440px] px-6 py-6">
      {/* Off-screen source media elements inside viewport (1% opacity behind layout so Chromium never pauses video frame decoding) */}
      <video
        ref={camVideoRef}
        muted
        playsInline
        autoPlay
        aria-hidden="true"
        className="pointer-events-none fixed right-0 bottom-0 -z-10 h-2 w-2 opacity-[0.01]"
      />
      <video
        ref={screenVideoRef}
        muted
        playsInline
        autoPlay
        aria-hidden="true"
        className="pointer-events-none fixed right-0 bottom-0 -z-10 h-2 w-2 opacity-[0.01]"
      />
      <video
        ref={localVideoRef}
        playsInline
        autoPlay
        aria-hidden="true"
        className="pointer-events-none fixed right-0 bottom-0 -z-10 h-2 w-2 opacity-[0.01]"
      />

      {/* Top Studio Status & Action Bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <div className="flex items-center gap-3 text-xs text-slate-400">
            {isLive && liveStream ? (
              <>
                <span className="inline-flex items-center gap-1.5 font-semibold text-rose-400">
                  <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
                  En directo
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-200 tabular-nums">
                  Código {liveStream.id}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{elapsedText}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums text-slate-200">
                  <Users className="h-3.5 w-3.5 text-slate-400" />
                  {viewerCount}
                </span>
              </>
            ) : (
              <>
                <span>Estudio de transmisión</span>
                <span aria-hidden="true">·</span>
                <span>Preparado para emitir en {resolution}</span>
              </>
            )}
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white">
            {title || 'Sin título'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isLive && liveStream && (
            <>
              <button
                type="button"
                onClick={copyShareLink}
                className="cursor-pointer inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#131722] px-3.5 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-[#1A202E]"
              >
                {copiedLink ? (
                  <Check className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Copy className="h-4 w-4 text-slate-400" />
                )}
                <span>{copiedLink ? 'Enlace copiado' : 'Copiar enlace'}</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenViewerPreview(liveStream.id)}
                className="cursor-pointer inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#131722] px-3.5 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-[#1A202E]"
              >
                <ExternalLink className="h-4 w-4 text-slate-400" />
                <span>Ver sala</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={toggleRecording}
            className={`cursor-pointer inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors ${
              isRecording
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                : 'border-white/10 bg-[#131722] text-slate-200 hover:bg-[#1A202E]'
            }`}
          >
            {isRecording ? (
              <Square className="h-4 w-4 fill-current" />
            ) : (
              <CircleDot className="h-4 w-4 text-slate-400" />
            )}
            <span>{isRecording ? 'Detener grabación' : 'Grabar WebM'}</span>
          </button>

          {recordedUrl && (
            <a
              href={recordedUrl}
              download={`onda-vivo-${Date.now()}.webm`}
              className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-sm font-medium text-emerald-300 transition-colors hover:bg-emerald-500/25"
            >
              <Download className="h-4 w-4" />
              <span>Descargar video</span>
            </a>
          )}

          {isLive ? (
            <button
              type="button"
              onClick={stopBroadcast}
              className="cursor-pointer inline-flex items-center gap-2 rounded-lg bg-rose-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-500"
            >
              <Square className="h-4 w-4 fill-current" />
              <span>Finalizar transmisión</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={startBroadcast}
              className="cursor-pointer inline-flex items-center gap-2 rounded-lg bg-rose-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-500"
            >
              <Radio className="h-4 w-4" />
              <span>Iniciar transmisión</span>
            </button>
          )}
        </div>
      </div>

      {mediaError && (
        <div
          role="alert"
          className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
        >
          <span>{mediaError}</span>
          <div className="flex items-center gap-3">
            {screenPolicyBlocked && (
              <a
                href={`${window.location.origin}/?view=studio`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-500"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Abrir estudio en pestaña nueva</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                setMediaError(null);
              }}
              className="cursor-pointer text-xs font-medium text-rose-300 underline"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* Main Studio Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left/Center Program Monitor + Scene Switcher + Settings */}
        <div className="space-y-5 lg:col-span-8 xl:col-span-9">
          {/* 16:9 Program Canvas */}
          <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-black">
            <canvas
              ref={canvasRef}
              className="aspect-video w-full object-contain"
            />

            {!screenActive && slides.length === 0 && (sceneMode === 'screen' || sceneMode === 'pip' || sceneMode === 'split') && (
              <div className="absolute inset-0 flex flex-wrap items-center justify-center gap-3 bg-black/45 px-4">
                <button
                  type="button"
                  onClick={() => void toggleScreenShare()}
                  className="cursor-pointer inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg transition-colors hover:bg-rose-500"
                >
                  <Monitor className="h-4 w-4" />
                  <span>Compartir pantalla ahora</span>
                </button>
                {screenPolicyBlocked && (
                  <a
                    href={`${window.location.origin}/?view=studio`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-[#131722]/90 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1A202E]"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>Abrir en pestaña nueva</span>
                  </a>
                )}
              </div>
            )}

            {/* Floating Live Reactions Overlay */}
            <div className="pointer-events-none absolute right-5 bottom-5 flex flex-col items-end gap-1.5">
              {reactions.map((r) => (
                <div
                  key={r.id}
                  className="animate-reaction-float rounded-md bg-black/70 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm"
                >
                  {r.kind === 'heart' && '♥'}
                  {r.kind === 'fire' && '▲'}
                  {r.kind === 'applause' && '★'}
                  {r.kind === 'spark' && '✦'}{' '}
                  <span className="text-slate-300">{r.sender}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Primary Media & Scene Toolbar */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-white/[0.08] bg-[#131722] p-4 md:grid-cols-2">
            {/* Input Sources */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold tracking-wide text-slate-300">
                  Fuentes de audio y video
                </h2>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-400">Nivel audio</span>
                  <div className="h-2 w-24 overflow-hidden rounded-full bg-[#0B0E14]">
                    <div
                      className="h-full bg-emerald-500 transition-[width] duration-75"
                      style={{ width: `${micLevel}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void toggleCamera()}
                  className={`cursor-pointer inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    camActive
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-white/10 bg-[#1A202E] text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {camActive ? <Camera className="h-4 w-4" /> : <CameraOff className="h-4 w-4" />}
                  <span>{camActive ? 'Cámara activa' : 'Activar cámara'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void toggleMicrophone()}
                  className={`cursor-pointer inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    micActive
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-white/10 bg-[#1A202E] text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {micActive ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                  <span>{micActive ? 'Micrófono activo' : 'Activar micrófono'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void toggleScreenShare()}
                  className={`cursor-pointer inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    screenActive
                      ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                      : 'border-white/10 bg-[#1A202E] text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {screenActive ? <Monitor className="h-4 w-4" /> : <MonitorOff className="h-4 w-4" />}
                  <span>{screenActive ? 'Pantalla activa' : 'Compartir pantalla'}</span>
                </button>

                <button
                  type="button"
                  onClick={toggleTestSignal}
                  className={`cursor-pointer inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    testSignalActive
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                      : 'border-white/10 bg-[#1A202E] text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <Tv className="h-4 w-4" />
                  <span>{testSignalActive ? 'Señal de prueba activa' : 'Señal de prueba'}</span>
                </button>

                <label className="cursor-pointer inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#1A202E] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10">
                  <Film className="h-4 w-4" />
                  <span>{localVideoName ? localVideoName.slice(0, 18) : 'Video local'}</span>
                  <input
                    type="file"
                    accept="video/*"
                    onChange={(e) => void handleLocalVideoUpload(e)}
                    className="hidden"
                  />
                </label>

                <label className="cursor-pointer inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#1A202E] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10">
                  <Images className="h-4 w-4" />
                  <span>{slides.length > 0 ? `Diapositivas (${slides.length})` : 'Diapositivas'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleSlidesUpload}
                    className="hidden"
                  />
                </label>

                {localVideoName && (
                  <button
                    type="button"
                    onClick={toggleMonitorLocalVideoAudio}
                    title="Escuchar o silenciar el audio del video local en tus altavoces (el público lo sigue escuchando)"
                    className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                      monitorLocalVideoAudio
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/10 bg-[#1A202E] text-slate-300 hover:text-white'
                    }`}
                  >
                    {monitorLocalVideoAudio ? (
                      <Volume2 className="h-3.5 w-3.5" />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5" />
                    )}
                    <span>{monitorLocalVideoAudio ? 'Audio local activo' : 'Monitor silenciado'}</span>
                  </button>
                )}
              </div>

              {slides.length > 0 && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0B0E14] px-3 py-2 text-xs">
                  <span className="truncate text-slate-300">
                    Diapositiva {activeSlideIndex + 1} de {slides.length} · {slides[activeSlideIndex]?.name}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={activeSlideIndex === 0}
                      onClick={() => setActiveSlideIndex((i) => Math.max(0, i - 1))}
                      className="cursor-pointer rounded p-1 text-slate-300 hover:bg-white/10 disabled:opacity-35"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={activeSlideIndex >= slides.length - 1}
                      onClick={() => setActiveSlideIndex((i) => Math.min(slides.length - 1, i + 1))}
                      className="cursor-pointer rounded p-1 text-slate-300 hover:bg-white/10 disabled:opacity-35"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={clearSlides}
                      className="cursor-pointer ml-1 text-slate-400 hover:text-rose-400"
                    >
                      Quitar
                    </button>
                  </div>
                </div>
              )}

              {screenPolicyBlocked && !screenActive && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0B0E14] px-3 py-2 text-xs text-slate-300">
                  <span>La vista previa integrada bloquea la captura de pantalla del sistema.</span>
                  <a
                    href={`${window.location.origin}/?view=studio`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-rose-400 hover:text-rose-300"
                  >
                    <span>Abrir estudio en pestaña nueva</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}

              {/* Device selectors */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select
                  aria-label="Seleccionar cámara"
                  value={selectedVideoId}
                  onChange={(e) => {
                    setSelectedVideoId(e.target.value);
                    if (camActive) void toggleCamera(e.target.value);
                  }}
                  className="rounded-lg border border-white/10 bg-[#0B0E14] px-2.5 py-2 text-xs text-slate-200 focus:border-rose-500 focus:outline-none"
                >
                  <option value="">Cámara predeterminada</option>
                  {videoDevices.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId}>
                      {d.label || `Cámara ${idx + 1}`}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Seleccionar micrófono"
                  value={selectedAudioId}
                  onChange={(e) => {
                    setSelectedAudioId(e.target.value);
                    if (micActive) void toggleMicrophone(e.target.value);
                  }}
                  className="rounded-lg border border-white/10 bg-[#0B0E14] px-2.5 py-2 text-xs text-slate-200 focus:border-rose-500 focus:outline-none"
                >
                  <option value="">Micrófono predeterminado</option>
                  {audioDevices.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId}>
                      {d.label || `Micrófono ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Scene Composer & Lower Third */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold tracking-wide text-slate-300">
                  Composición de escena en vivo
                </h2>
                <button
                  type="button"
                  onClick={() => setMirrorCamera((v) => !v)}
                  className={`cursor-pointer inline-flex items-center gap-1.5 text-xs transition-colors ${
                    mirrorCamera ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" />
                  <span>Espejo {mirrorCamera ? 'activo' : 'desactivado'}</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSceneMode('camera')}
                  className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                    sceneMode === 'camera'
                      ? 'bg-white text-slate-950'
                      : 'border border-white/10 bg-[#1A202E] text-slate-300 hover:text-white'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>Solo cámara</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSceneMode('screen')}
                  className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                    sceneMode === 'screen'
                      ? 'bg-white text-slate-950'
                      : 'border border-white/10 bg-[#1A202E] text-slate-300 hover:text-white'
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  <span>Pantalla</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSceneMode('pip')}
                  className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                    sceneMode === 'pip'
                      ? 'bg-white text-slate-950'
                      : 'border border-white/10 bg-[#1A202E] text-slate-300 hover:text-white'
                  }`}
                >
                  <PictureInPicture2 className="h-3.5 w-3.5" />
                  <span>Pantalla + Cámara</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSceneMode('split')}
                  className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                    sceneMode === 'split'
                      ? 'bg-white text-slate-950'
                      : 'border border-white/10 bg-[#1A202E] text-slate-300 hover:text-white'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>Dividida</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSceneMode('pause')}
                  className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                    sceneMode === 'pause'
                      ? 'bg-rose-600 text-white'
                      : 'border border-white/10 bg-[#1A202E] text-slate-300 hover:text-white'
                  }`}
                >
                  <PauseCircle className="h-3.5 w-3.5" />
                  <span>Pausa</span>
                </button>
              </div>

              {/* Lower Third Toggle & Fields */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowLowerThird((v) => !v)}
                  className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    showLowerThird
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                      : 'border-white/10 bg-[#1A202E] text-slate-300 hover:text-white'
                  }`}
                >
                  <Type className="h-3.5 w-3.5" />
                  <span>Rótulo en pantalla</span>
                </button>

                <input
                  type="text"
                  value={lowerThirdName}
                  maxLength={38}
                  onChange={(e) => setLowerThirdName(e.target.value)}
                  placeholder="Nombre en rótulo"
                  className="min-w-[130px] flex-1 rounded-lg border border-white/10 bg-[#0B0E14] px-2.5 py-2 text-xs text-white focus:border-rose-500 focus:outline-none"
                />
                <input
                  type="text"
                  value={lowerThirdRole}
                  maxLength={52}
                  onChange={(e) => setLowerThirdRole(e.target.value)}
                  placeholder="Cargo o subtítulo"
                  className="min-w-[140px] flex-1 rounded-lg border border-white/10 bg-[#0B0E14] px-2.5 py-2 text-xs text-white focus:border-rose-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Broadcast Details Form */}
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-white/[0.08] bg-[#131722] p-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block space-y-1.5 sm:col-span-2">
              <span className="text-xs font-medium text-slate-400">Título de la transmisión</span>
              <input
                type="text"
                value={title}
                maxLength={90}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#0B0E14] px-3 py-2 text-sm text-white focus:border-rose-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-400">Anfitrión</span>
              <input
                type="text"
                value={hostName}
                maxLength={40}
                onChange={(e) => setHostName(e.target.value)}
                className="w-full rounded-lg border border-white/10 bg-[#0B0E14] px-3 py-2 text-sm text-white focus:border-rose-500 focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-400">Categoría</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#0B0E14] px-2.5 py-2 text-sm text-white focus:border-rose-500 focus:outline-none"
                >
                  {STREAM_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-400">Calidad</span>
                <select
                  value={resolution}
                  disabled={isLive}
                  onChange={(e) => setResolution(e.target.value === '1080p' ? '1080p' : '720p')}
                  className="w-full rounded-lg border border-white/10 bg-[#0B0E14] px-2.5 py-2 text-sm text-white focus:border-rose-500 focus:outline-none disabled:opacity-50"
                >
                  <option value="720p">720p HD</option>
                  <option value="1080p">1080p Full HD</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        {/* Right Dock: Live Chat */}
        <div className="lg:col-span-4 xl:col-span-3">
          <LiveChatPanel
            messages={messages}
            pinnedMessage={pinnedMessage}
            viewerCount={viewerCount}
            userRole="host"
            displayName={hostName}
            onSendMessage={sendChatMessage}
            onPinMessage={pinChatMessage}
            onSendReaction={sendReaction}
            disabled={!isLive}
          />
        </div>
      </div>
    </div>
  );
}
