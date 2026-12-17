import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Maximize2,
  PictureInPicture2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  ChatMessage,
  ReactionEvent,
  ReactionKind,
  StreamSummary,
} from '../types/stream';
import {
  ICE_SERVERS,
  formatDuration,
  getWebSocketUrl,
} from '../lib/rtc';
import { LiveChatPanel } from './LiveChatPanel';

interface ViewerRoomProps {
  roomId: string;
  onBackToDirectory: () => void;
}

export function ViewerRoom({ roomId, onBackToDirectory }: ViewerRoomProps) {
  const [stream, setStream] = useState<StreamSummary | null>(null);
  const [viewerCount, setViewerCount] = useState(0);
  const [elapsedText, setElapsedText] = useState('00:00');
  const [connectionStatus, setConnectionStatus] = useState<
    'connecting' | 'connected' | 'ended' | 'error'
  >('connecting');
  const [statusMessage, setStatusMessage] = useState('Conectando con la transmisión...');
  const [videoResolution, setVideoResolution] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState(() => {
    const saved = localStorage.getItem('onda_vivo_viewer_name');
    return saved || 'Espectador';
  });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pinnedMessage, setPinnedMessage] = useState<ChatMessage | null>(null);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);

  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);

  const handleChangeDisplayName = (name: string) => {
    setDisplayName(name);
    localStorage.setItem('onda_vivo_viewer_name', name);
  };

  // Update elapsed clock
  useEffect(() => {
    if (!stream || connectionStatus === 'ended' || connectionStatus === 'error') return;
    const timer = setInterval(() => {
      setElapsedText(formatDuration(stream.startedAt));
    }, 1000);
    setElapsedText(formatDuration(stream.startedAt));
    return () => clearInterval(timer);
  }, [stream, connectionStatus]);

  // Connect WebSocket & WebRTC receiver
  useEffect(() => {
    const ws = new WebSocket(getWebSocketUrl());
    wsRef.current = ws;

    const cleanupPeer = () => {
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }
      pendingCandidatesRef.current = [];
    };

    const ensurePeer = () => {
      if (pcRef.current) return pcRef.current;

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pcRef.current = pc;

      pc.ontrack = (event) => {
        const remoteStream = event.streams[0];
        const videoEl = videoRef.current;
        if (!remoteStream || !videoEl) return;

        if (videoEl.srcObject !== remoteStream) {
          videoEl.srcObject = remoteStream;
          videoEl.volume = volume;
          videoEl.muted = false;
          void videoEl
            .play()
            .then(() => {
              setNeedsAudioUnlock(false);
              setIsMuted(false);
            })
            .catch((err: unknown) => {
              if (err instanceof DOMException && err.name === 'AbortError') {
                return;
              }
              videoEl.muted = true;
              setIsMuted(true);
              setNeedsAudioUnlock(true);
              void videoEl.play().catch(() => undefined);
            });
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'rtc:ice-candidate',
              candidate: event.candidate,
            })
          );
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setConnectionStatus('connected');
        } else if (pc.connectionState === 'failed') {
          setStatusMessage('Se interrumpió la conexión WebRTC. Esperando reconexión...');
        }
      };

      return pc;
    };

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'viewer:join',
          roomId,
          displayName,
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
        case 'room:error': {
          setConnectionStatus('error');
          setStatusMessage(
            typeof msg.message === 'string'
              ? msg.message
              : 'No se encontró la transmisión.'
          );
          break;
        }

        case 'room:state': {
          const info = msg.stream as StreamSummary;
          setStream(info);
          setViewerCount(info.viewerCount);
          setMessages((msg.chatHistory as ChatMessage[]) || []);
          setPinnedMessage((msg.pinnedMessage as ChatMessage | null) || null);
          break;
        }

        case 'room:metadata': {
          const info = msg.stream as StreamSummary;
          setStream(info);
          setViewerCount(info.viewerCount);
          break;
        }

        case 'viewer:count': {
          if (typeof msg.viewerCount === 'number') {
            setViewerCount(msg.viewerCount);
          }
          break;
        }

        case 'rtc:offer': {
          if (!msg.sdp) return;
          cleanupPeer();
          const pc = ensurePeer();
          await pc.setRemoteDescription(
            new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit)
          );
          for (const candidate of pendingCandidatesRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => undefined);
          }
          pendingCandidatesRef.current = [];

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          ws.send(
            JSON.stringify({
              type: 'rtc:answer',
              sdp: answer,
            })
          );
          break;
        }

        case 'rtc:ice-candidate': {
          if (!msg.candidate) return;
          const init = msg.candidate as RTCIceCandidateInit;
          const pc = pcRef.current;
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(init)).catch(() => undefined);
          } else {
            pendingCandidatesRef.current.push(init);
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

        case 'stream:ended': {
          cleanupPeer();
          setConnectionStatus('ended');
          setStatusMessage(
            typeof msg.reason === 'string'
              ? msg.reason
              : 'La transmisión ha finalizado.'
          );
          break;
        }

        default:
          break;
      }
    };

    ws.onerror = () => {
      setConnectionStatus('error');
      setStatusMessage('Error al conectar con el servidor de transmisión.');
    };

    return () => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'viewer:leave' }));
        ws.close();
      }
      cleanupPeer();
    };
  }, [roomId]);

  const unlockAudio = useCallback(() => {
    if (!videoRef.current) return;
    videoRef.current.muted = false;
    videoRef.current.volume = volume;
    void videoRef.current.play().catch(() => undefined);
    setIsMuted(false);
    setNeedsAudioUnlock(false);
  }, [volume]);

  const toggleMute = () => {
    if (!videoRef.current) return;
    const nextMuted = !isMuted;
    videoRef.current.muted = nextMuted;
    setIsMuted(nextMuted);
    if (!nextMuted) {
      setNeedsAudioUnlock(false);
    }
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    if (videoRef.current) {
      videoRef.current.volume = val;
      if (val > 0 && isMuted) {
        videoRef.current.muted = false;
        setIsMuted(false);
        setNeedsAudioUnlock(false);
      }
    }
  };

  const handleFullscreen = async () => {
    if (!stageRef.current) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await stageRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  const handlePictureInPicture = async () => {
    if (!videoRef.current || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await videoRef.current.requestPictureInPicture();
      }
    } catch {
      // Ignore PiP error
    }
  };

  const copyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?stream=${roomId}`);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const sendChatMessage = (text: string) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(
      JSON.stringify({
        type: 'chat:send',
        sender: displayName,
        text,
      })
    );
  };

  const sendReaction = (kind: ReactionKind) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(
      JSON.stringify({
        type: 'reaction:send',
        kind,
        sender: displayName,
      })
    );
  };

  return (
    <div className="mx-auto max-w-[1440px] px-6 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackToDirectory}
          className="cursor-pointer inline-flex items-center gap-2 text-sm font-medium text-slate-300 transition-colors hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Volver a transmisiones</span>
        </button>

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
          <span>{copiedLink ? 'Enlace copiado' : 'Compartir sala'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Video Player + Stream Details */}
        <div className="space-y-4 lg:col-span-8 xl:col-span-9">
          <div
            ref={stageRef}
            className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-black"
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              onLoadedMetadata={() => {
                const v = videoRef.current;
                if (v && v.videoWidth > 0) {
                  setVideoResolution(`${v.videoWidth}×${v.videoHeight}`);
                }
              }}
              className="aspect-video w-full bg-black object-contain"
            />

            {/* Connecting / Ended / Error Overlay */}
            {connectionStatus !== 'connected' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0B0E14]/90 px-6 text-center">
                <p className="font-['Outfit'] text-xl font-semibold text-white">
                  {connectionStatus === 'connecting' && 'Conectando señal en vivo...'}
                  {connectionStatus === 'ended' && 'Transmisión finalizada'}
                  {connectionStatus === 'error' && 'Sala no disponible'}
                </p>
                <p className="mt-2 max-w-md text-sm text-slate-400">{statusMessage}</p>
                {(connectionStatus === 'ended' || connectionStatus === 'error') && (
                  <button
                    type="button"
                    onClick={onBackToDirectory}
                    className="cursor-pointer mt-5 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-500"
                  >
                    Explorar transmisiones
                  </button>
                )}
              </div>
            )}

            {/* Autoplay Audio Unlock Prompt */}
            {connectionStatus === 'connected' && needsAudioUnlock && (
              <button
                type="button"
                onClick={unlockAudio}
                className="cursor-pointer absolute top-4 left-4 inline-flex items-center gap-2 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg transition-colors hover:bg-rose-500"
              >
                <Volume2 className="h-4 w-4" />
                <span>Activar sonido de la transmisión</span>
              </button>
            )}

            {/* Floating Reactions */}
            <div className="pointer-events-none absolute right-5 bottom-16 flex flex-col items-end gap-1.5">
              {reactions.map((r) => (
                <div
                  key={r.id}
                  className="animate-reaction-float rounded-md bg-black/75 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm"
                >
                  {r.kind === 'heart' && '♥'}
                  {r.kind === 'fire' && '▲'}
                  {r.kind === 'applause' && '★'}
                  {r.kind === 'spark' && '✦'}{' '}
                  <span className="text-slate-300">{r.sender}</span>
                </div>
              ))}
            </div>

            {/* Bottom Player Controls */}
            <div className="flex items-center justify-between gap-4 border-t border-white/[0.08] bg-[#131722]/95 px-4 py-2.5">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
                  className="cursor-pointer rounded-md p-1.5 text-slate-200 transition-colors hover:bg-white/10"
                >
                  {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  aria-label="Volumen"
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  className="h-1.5 w-24 accent-rose-500"
                />
                {videoResolution && (
                  <span className="hidden sm:inline font-mono text-xs text-slate-400 tabular-nums">
                    {videoResolution}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handlePictureInPicture()}
                  title="Ventana flotante"
                  className="cursor-pointer rounded-md p-1.5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <PictureInPicture2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleFullscreen()}
                  title="Pantalla completa"
                  className="cursor-pointer rounded-md p-1.5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <Maximize2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Stream Metadata Section (Zero-pill clean typography) */}
          {stream && (
            <div className="rounded-xl border border-white/[0.08] bg-[#131722] p-5">
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400">
                {connectionStatus !== 'ended' && (
                  <>
                    <span className="inline-flex items-center gap-1.5 font-semibold text-rose-400">
                      <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
                      En directo
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span className="text-slate-200">{stream.category}</span>
                <span aria-hidden="true">·</span>
                <span>Anfitrión: {stream.hostName}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums text-slate-200">
                  <Users className="h-3.5 w-3.5 text-slate-400" />
                  {viewerCount}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{elapsedText}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">Sala {stream.id}</span>
              </div>

              <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white text-balance">
                {stream.title}
              </h1>
            </div>
          )}
        </div>

        {/* Live Chat Sidebar */}
        <div className="lg:col-span-4 xl:col-span-3">
          <LiveChatPanel
            messages={messages}
            pinnedMessage={pinnedMessage}
            viewerCount={viewerCount}
            userRole="viewer"
            displayName={displayName}
            onChangeDisplayName={handleChangeDisplayName}
            onSendMessage={sendChatMessage}
            onSendReaction={sendReaction}
            disabled={connectionStatus === 'ended' || connectionStatus === 'error'}
          />
        </div>
      </div>
    </div>
  );
}
