import { useEffect, useState } from 'react';
import { ArrowRight, Radio, Users } from 'lucide-react';
import type { StreamSummary, StudioPreset } from '../types/stream';
import {
  STUDIO_PRESETS,
  STUDIO_STANDBY_IMAGE,
  formatDuration,
} from '../lib/rtc';

interface DirectoryViewProps {
  streams: StreamSummary[];
  onStartStudio: (preset?: StudioPreset) => void;
  onJoinStream: (roomId: string) => void;
}

export function DirectoryView({
  streams,
  onStartStudio,
  onJoinStream,
}: DirectoryViewProps) {
  const [codeInput, setCodeInput] = useState('');
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (streams.length === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [streams.length]);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = codeInput.trim().toUpperCase();
    if (!cleaned) return;
    onJoinStream(cleaned);
  };

  return (
    <main className="mx-auto max-w-[1440px] px-6 py-10 space-y-14">
      {/* Hero Split */}
      <section className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12">
        <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#131722] p-8 lg:col-span-6">
          <div>
            <p className="text-xs font-medium tracking-wide text-rose-400">
              Estudio WebRTC en directo
            </p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-white text-balance sm:text-[42px] sm:leading-[1.12]">
              Transmite video en vivo con escenas y chat en tiempo real
            </h1>
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-slate-300">
              Combina cámara, pantalla compartida, rótulos inferiores y grabación local sin instalar programas externos. Comparte el enlace de tu sala para recibir espectadores al instante.
            </p>
          </div>

          <div className="mt-8 space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onStartStudio()}
                className="cursor-pointer inline-flex items-center gap-2 rounded-lg bg-rose-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-rose-500"
              >
                <Radio className="h-4 w-4" />
                <span>Abrir estudio de transmisión</span>
              </button>
            </div>

            <form
              onSubmit={handleJoinSubmit}
              className="flex flex-wrap items-center gap-2 border-t border-white/[0.08] pt-5"
            >
              <input
                type="text"
                value={codeInput}
                maxLength={12}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="Código de sala (ej. A4K9M2)"
                className="min-w-[200px] flex-1 rounded-lg border border-white/10 bg-[#0B0E14] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-rose-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!codeInput.trim()}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#1A202E] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <span>Ver sala</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>

        <div className="relative min-h-[300px] overflow-hidden rounded-xl border border-white/[0.08] bg-[#131722] lg:col-span-6">
          <img
            src={STUDIO_STANDBY_IMAGE}
            alt="Sala de control audiovisual de Onda Vivo"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0E14]/90 via-[#0B0E14]/25 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-6">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
              <span>Baja latencia WebRTC</span>
              <span aria-hidden="true">·</span>
              <span>Compositor 1080p</span>
              <span aria-hidden="true">·</span>
              <span>Grabación WebM</span>
            </div>
            <p className="mt-1.5 text-lg font-medium text-white">
              Control total de cámara, pantalla y mezcla de audio en el navegador
            </p>
          </div>
        </div>
      </section>

      {/* Active Live Broadcasts */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-white/[0.08] pb-3">
          <h2 className="text-xl font-semibold text-white">
            Transmisiones activas ahora
          </h2>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {streams.length} {streams.length === 1 ? 'sala en directo' : 'salas en directo'}
          </span>
        </div>

        {streams.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#131722] px-6 py-12 text-center">
            <p className="text-base font-medium text-white">
              No hay transmisiones activas en este momento
            </p>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-slate-400">
              Inicia una emisión desde el estudio y copia el enlace de la sala en otra pestaña o dispositivo para probar el video en vivo y el chat en tiempo real.
            </p>
            <button
              type="button"
              onClick={() => onStartStudio()}
              className="cursor-pointer mt-5 inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rose-500"
            >
              <Radio className="h-4 w-4" />
              <span>Comenzar primera transmisión</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {streams.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onJoinStream(item.id)}
                className="group cursor-pointer overflow-hidden rounded-xl border border-white/[0.08] bg-[#131722] text-left transition-colors hover:border-white/20"
              >
                <div className="relative aspect-video w-full overflow-hidden bg-[#0B0E14]">
                  {item.thumbnail ? (
                    <img
                      src={item.thumbnail}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <img
                      src={STUDIO_STANDBY_IMAGE}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover opacity-75"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                  <div className="absolute bottom-3 left-3 flex items-center gap-2 text-xs text-white">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-rose-400">
                      <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
                      En directo
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatDuration(item.startedAt, now)}
                    </span>
                  </div>
                </div>

                <div className="p-4">
                  <h3 className="truncate text-base font-semibold text-white">
                    {item.title}
                  </h3>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span>{item.hostName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums text-slate-300">
                      <Users className="h-3.5 w-3.5" />
                      {item.viewerCount}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Studio Quick-Start Templates */}
      <section className="space-y-5">
        <div className="border-b border-white/[0.08] pb-3">
          <h2 className="text-xl font-semibold text-white">
            Plantillas rápidas de estudio
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Precarga título, categoría y rótulo inferior para salir al aire en segundos.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {STUDIO_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onStartStudio(preset)}
              className="group cursor-pointer grid grid-cols-1 overflow-hidden rounded-xl border border-white/[0.08] bg-[#131722] text-left transition-colors hover:border-white/20 sm:grid-cols-5"
            >
              <div className="aspect-video sm:aspect-auto sm:col-span-2 overflow-hidden bg-[#0B0E14]">
                <img
                  src={preset.posterUrl}
                  alt={preset.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </div>
              <div className="flex flex-col justify-between p-5 sm:col-span-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span>{preset.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{preset.hostName}</span>
                  </div>
                  <h3 className="mt-1.5 text-lg font-semibold text-white">
                    {preset.title}
                  </h3>
                </div>
                <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-rose-400 group-hover:text-rose-300">
                  <span>Configurar en el estudio</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
