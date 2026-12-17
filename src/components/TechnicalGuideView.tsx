interface TechnicalGuideViewProps {
  onOpenStudio: () => void;
}

export function TechnicalGuideView({ onOpenStudio }: TechnicalGuideViewProps) {
  return (
    <main className="mx-auto max-w-[960px] px-6 py-10 space-y-10">
      <div className="border-b border-white/[0.08] pb-6">
        <h1 className="text-3xl font-semibold tracking-tight text-white">
          Cómo funciona la transmisión en Onda Vivo
        </h1>
        <p className="mt-2 text-base leading-relaxed text-slate-300">
          Onda Vivo utiliza WebRTC de baja latencia con señalización WebSocket en tiempo real y un mezclador de escenas basado en Canvas HTML5 y Web Audio API.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="rounded-xl border border-white/[0.08] bg-[#131722] p-6">
          <h2 className="text-lg font-semibold text-white">
            01. Compositor de escenas sin cortes
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            Al cambiar entre cámara, pantalla compartida, imagen en imagen, vista dividida o escena de pausa, la señal saliente mantiene un flujo continuo de 30 cuadros por segundo para que los espectadores no sufran interrupciones ni recargas.
          </p>
        </section>

        <section className="rounded-xl border border-white/[0.08] bg-[#131722] p-6">
          <h2 className="text-lg font-semibold text-white">
            02. Prueba rápida en dos pestañas
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            Abre el estudio, activa tu cámara o la señal de prueba integrada y pulsa Iniciar transmisión. Luego copia el enlace de la sala en otra pestaña o navegador para verificar el video en directo, las reacciones y el chat.
          </p>
        </section>

        <section className="rounded-xl border border-white/[0.08] bg-[#131722] p-6">
          <h2 className="text-lg font-semibold text-white">
            03. Mezcla de audio y medidor real
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            El estudio combina el audio de tu micrófono con el audio de la pestaña o ventana compartida mediante Web Audio API, mostrando en tiempo real el nivel de entrada real de tu micrófono.
          </p>
        </section>

        <section className="rounded-xl border border-white/[0.08] bg-[#131722] p-6">
          <h2 className="text-lg font-semibold text-white">
            04. Grabación local en WebM
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            Puedes grabar directamente la mezcla final de video y audio en tu dispositivo usando MediaRecorder y descargar el archivo al instante al detener la grabación.
          </p>
        </section>
      </div>

      <div>
        <button
          type="button"
          onClick={onOpenStudio}
          className="cursor-pointer rounded-lg bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rose-500"
        >
          Ir al estudio de transmisión
        </button>
      </div>
    </main>
  );
}
