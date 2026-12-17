import { useEffect, useRef, useState } from 'react';
import { Flame, HandMetal, Heart, Pin, PinOff, Send, Sparkles } from 'lucide-react';
import type { ChatMessage, ReactionKind } from '../types/stream';
import { formatClockTime } from '../lib/rtc';

interface LiveChatPanelProps {
  messages: ChatMessage[];
  pinnedMessage: ChatMessage | null;
  viewerCount: number;
  userRole: 'host' | 'viewer';
  displayName: string;
  onChangeDisplayName?: (name: string) => void;
  onSendMessage: (text: string) => void;
  onPinMessage?: (messageId: string | null) => void;
  onSendReaction?: (kind: ReactionKind) => void;
  disabled?: boolean;
}

export function LiveChatPanel({
  messages,
  pinnedMessage,
  viewerCount,
  userRole,
  displayName,
  onChangeDisplayName,
  onSendMessage,
  onPinMessage,
  onSendReaction,
  disabled = false,
}: LiveChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(displayName);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setNameDraft(displayName);
  }, [displayName]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || disabled) return;
    onSendMessage(trimmed);
    setDraft('');
  };

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nameDraft.trim();
    if (clean && onChangeDisplayName) {
      onChangeDisplayName(clean);
    }
    setEditingName(false);
  };

  return (
    <aside className="flex h-full min-h-[420px] flex-col rounded-xl border border-white/[0.08] bg-[#131722]">
      <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Chat en directo</h2>
          <p className="text-xs text-slate-400 tabular-nums">
            {viewerCount} {viewerCount === 1 ? 'espectador conectado' : 'espectadores conectados'}
          </p>
        </div>

        {onChangeDisplayName && !editingName && (
          <button
            type="button"
            onClick={() => setEditingName(true)}
            className="cursor-pointer text-xs font-medium text-slate-300 underline decoration-white/20 underline-offset-4 hover:text-white"
          >
            {displayName}
          </button>
        )}
      </div>

      {editingName && onChangeDisplayName && (
        <form
          onSubmit={handleSaveName}
          className="flex items-center gap-2 border-b border-white/[0.08] bg-[#0F131D] px-4 py-2.5"
        >
          <input
            type="text"
            value={nameDraft}
            maxLength={32}
            onChange={(e) => setNameDraft(e.target.value)}
            placeholder="Tu nombre"
            className="min-w-0 flex-1 rounded-md border border-white/10 bg-[#1A202E] px-2.5 py-1.5 text-xs text-white focus:border-rose-500 focus:outline-none"
          />
          <button
            type="submit"
            className="cursor-pointer whitespace-nowrap shrink-0 rounded-md bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/15"
          >
            Guardar
          </button>
        </form>
      )}

      {pinnedMessage && (
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] bg-[#191F2E] px-4 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs text-rose-400">
              <Pin className="h-3.5 w-3.5 shrink-0" />
              <span className="font-medium">Mensaje fijado</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span className="truncate text-slate-300">{pinnedMessage.sender}</span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-100 break-words">
              {pinnedMessage.text}
            </p>
          </div>
          {userRole === 'host' && onPinMessage && (
            <button
              type="button"
              onClick={() => onPinMessage(null)}
              title="Desfijar mensaje"
              className="cursor-pointer shrink-0 rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <PinOff className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      <div
        ref={listRef}
        className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5"
      >
        {messages.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center text-center">
            <p className="text-sm font-medium text-slate-300">
              La conversación está abierta
            </p>
            <p className="mt-1 max-w-[240px] text-xs leading-relaxed text-slate-500">
              {disabled
                ? 'Inicia la transmisión para habilitar el chat en tiempo real con tu audiencia.'
                : 'Los mensajes que envíes aparecerán al instante para todos en la sala.'}
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isPinned = pinnedMessage?.id === msg.id;
            return (
              <div
                key={msg.id}
                className="group flex items-start justify-between gap-2 text-sm leading-relaxed"
              >
                <div className="min-w-0 flex-1 break-words">
                  <div className="flex items-center gap-1.5 text-xs">
                    <span
                      className={
                        msg.role === 'host'
                          ? 'font-semibold text-rose-400'
                          : 'font-semibold text-slate-200'
                      }
                    >
                      {msg.sender}
                    </span>
                    {msg.role === 'host' && (
                      <>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="text-rose-400/90">Anfitrión</span>
                      </>
                    )}
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatClockTime(msg.timestamp)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[13px] text-slate-200">{msg.text}</p>
                </div>

                {userRole === 'host' && onPinMessage && (
                  <button
                    type="button"
                    onClick={() => onPinMessage(isPinned ? null : msg.id)}
                    title={isPinned ? 'Desfijar' : 'Fijar mensaje'}
                    className={`cursor-pointer shrink-0 rounded p-1 transition-opacity ${
                      isPinned
                        ? 'text-rose-400 opacity-100'
                        : 'text-slate-500 opacity-0 group-hover:opacity-100 hover:bg-white/10 hover:text-slate-200'
                    }`}
                  >
                    <Pin className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {onSendReaction && !disabled && (
        <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-2">
          <span className="text-xs text-slate-400">Reacciones</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSendReaction('heart')}
              aria-label="Enviar corazón"
              className="cursor-pointer rounded-md p-1.5 text-slate-300 transition-colors hover:bg-white/10 hover:text-rose-400"
            >
              <Heart className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onSendReaction('fire')}
              aria-label="Enviar fuego"
              className="cursor-pointer rounded-md p-1.5 text-slate-300 transition-colors hover:bg-white/10 hover:text-amber-400"
            >
              <Flame className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onSendReaction('applause')}
              aria-label="Enviar aplauso"
              className="cursor-pointer rounded-md p-1.5 text-slate-300 transition-colors hover:bg-white/10 hover:text-emerald-400"
            >
              <HandMetal className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onSendReaction('spark')}
              aria-label="Enviar destello"
              className="cursor-pointer rounded-md p-1.5 text-slate-300 transition-colors hover:bg-white/10 hover:text-sky-400"
            >
              <Sparkles className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-white/[0.08] p-3"
      >
        <input
          type="text"
          value={draft}
          maxLength={280}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={disabled ? 'Chat disponible al emitir' : 'Escribe un mensaje en vivo...'}
          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0B0E14] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-rose-500 focus:outline-none disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={disabled || !draft.trim()}
          aria-label="Enviar mensaje"
          className="cursor-pointer shrink-0 rounded-lg bg-rose-600 p-2.5 text-white transition-colors hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </aside>
  );
}
