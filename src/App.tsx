import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { StreamSummary, StudioPreset } from './types/stream';
import { getWebSocketUrl } from './lib/rtc';
import { TopBar } from './components/TopBar';
import { DirectoryView } from './components/DirectoryView';
import { BroadcastStudio } from './components/BroadcastStudio';
import { ViewerRoom } from './components/ViewerRoom';
import { TechnicalGuideView } from './components/TechnicalGuideView';

type AppView = 'directory' | 'studio' | 'viewer' | 'guide';

function readInitialRoute(): { view: AppView; roomId: string | null } {
  const params = new URLSearchParams(window.location.search);
  const streamCode = params.get('stream');
  if (streamCode && streamCode.trim()) {
    return { view: 'viewer', roomId: streamCode.trim().toUpperCase() };
  }
  const viewParam = params.get('view');
  if (viewParam === 'studio') {
    return { view: 'studio', roomId: null };
  }
  if (viewParam === 'guide') {
    return { view: 'guide', roomId: null };
  }
  return { view: 'directory', roomId: null };
}

export default function App() {
  const initialRoute = readInitialRoute();

  const [activeView, setActiveView] = useState<AppView>(initialRoute.view);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(initialRoute.roomId);
  const [selectedPreset, setSelectedPreset] = useState<StudioPreset | null>(null);
  const [isLiveBroadcaster, setIsLiveBroadcaster] = useState(false);

  const [streams, setStreams] = useState<StreamSummary[]>([]);
  const [joinModalOpen, setJoinModalOpen] = useState(false);
  const [joinCodeDraft, setJoinCodeDraft] = useState('');

  // Sync live directory in real time via WebSocket
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      ws = new WebSocket(getWebSocketUrl());

      ws.onopen = () => {
        ws?.send(JSON.stringify({ type: 'directory:subscribe' }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as Record<string, unknown>;
          if (msg.type === 'directory:update' && Array.isArray(msg.streams)) {
            setStreams(msg.streams as StreamSummary[]);
          }
        } catch {
          // Ignore malformed message
        }
      };

      ws.onclose = () => {
        if (!unmounted) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'directory:unsubscribe' }));
        ws.close();
      }
    };
  }, []);

  // Keep browser URL synced with ?stream=CODE or ?view=studio
  const syncUrl = useCallback((view: AppView, streamId: string | null) => {
    const url = new URL(window.location.href);
    if (streamId) {
      url.searchParams.set('stream', streamId);
      url.searchParams.delete('view');
    } else if (view === 'studio' || view === 'guide') {
      url.searchParams.delete('stream');
      url.searchParams.set('view', view);
    } else {
      url.searchParams.delete('stream');
      url.searchParams.delete('view');
    }
    window.history.replaceState({}, '', url.toString());
  }, []);

  const handleNavigate = (view: 'directory' | 'studio' | 'guide') => {
    setActiveRoomId(null);
    syncUrl(view, null);
    if (view === 'studio' && !isLiveBroadcaster) {
      setSelectedPreset(null);
    }
    setActiveView(view);
  };

  const handleStartStudio = (preset?: StudioPreset) => {
    setSelectedPreset(preset || null);
    setActiveRoomId(null);
    syncUrl('studio', null);
    setActiveView('studio');
  };

  const handleJoinStream = (roomId: string) => {
    const normalized = roomId.trim().toUpperCase();
    if (!normalized) return;
    setActiveRoomId(normalized);
    syncUrl('viewer', normalized);
    setActiveView('viewer');
    setJoinModalOpen(false);
    setJoinCodeDraft('');
  };

  const handleOpenViewerInNewTab = (roomId: string) => {
    const url = `${window.location.origin}/?stream=${roomId}`;
    navigator.clipboard?.writeText(url).catch(() => undefined);
    handleJoinStream(roomId);
  };

  return (
    <div className="min-h-screen bg-[#0B0E14] text-slate-100">
      <TopBar
        activeView={activeView}
        isLiveBroadcaster={isLiveBroadcaster}
        onNavigate={handleNavigate}
        onOpenJoinModal={() => setJoinModalOpen(true)}
      />

      {activeView === 'directory' && (
        <DirectoryView
          streams={streams}
          onStartStudio={handleStartStudio}
          onJoinStream={handleJoinStream}
        />
      )}

      {(activeView === 'studio' || isLiveBroadcaster) && (
        <div className={activeView === 'studio' ? 'block' : 'hidden'}>
          <BroadcastStudio
            initialPreset={selectedPreset}
            onLiveStateChange={setIsLiveBroadcaster}
            onOpenViewerPreview={handleOpenViewerInNewTab}
          />
        </div>
      )}

      {activeView === 'viewer' && activeRoomId && (
        <ViewerRoom
          roomId={activeRoomId}
          onBackToDirectory={() => handleNavigate('directory')}
        />
      )}

      {activeView === 'guide' && (
        <TechnicalGuideView onOpenStudio={() => handleStartStudio()} />
      )}

      {/* Join by Code Modal */}
      {joinModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="join-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-xl border border-white/10 bg-[#131722] p-6">
            <div className="flex items-center justify-between">
              <h2 id="join-modal-title" className="text-lg font-semibold text-white">
                Unirse a una transmisión
              </h2>
              <button
                type="button"
                onClick={() => setJoinModalOpen(false)}
                aria-label="Cerrar"
                className="cursor-pointer rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-sm text-slate-400">
              Ingresa el código de 6 caracteres compartido por el anfitrión.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleJoinStream(joinCodeDraft);
              }}
              className="mt-4 space-y-4"
            >
              <input
                type="text"
                autoFocus
                maxLength={12}
                value={joinCodeDraft}
                onChange={(e) => setJoinCodeDraft(e.target.value.toUpperCase())}
                placeholder="Ej. A4K9M2"
                className="w-full rounded-lg border border-white/10 bg-[#0B0E14] px-3.5 py-2.5 font-mono text-base uppercase tracking-wider text-white placeholder:text-slate-600 focus:border-rose-500 focus:outline-none"
              />
              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setJoinModalOpen(false)}
                  className="cursor-pointer rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-slate-300 hover:text-white"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!joinCodeDraft.trim()}
                  className="cursor-pointer rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-500 disabled:opacity-45"
                >
                  Entrar a la sala
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
