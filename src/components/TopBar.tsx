interface TopBarProps {
  activeView: 'directory' | 'studio' | 'viewer' | 'guide';
  isLiveBroadcaster: boolean;
  onNavigate: (view: 'directory' | 'studio' | 'guide') => void;
  onOpenJoinModal: () => void;
}

export function TopBar({
  activeView,
  isLiveBroadcaster,
  onNavigate,
  onOpenJoinModal,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#0B0E14]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-3.5">
        <button
          type="button"
          onClick={() => onNavigate('directory')}
          className="cursor-pointer whitespace-nowrap shrink-0 text-left font-['Outfit'] text-xl font-semibold tracking-tight text-white transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rose-500"
        >
          Onda Vivo
        </button>

        <nav
          aria-label="Navegación principal"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300"
        >
          <button
            type="button"
            onClick={() => onNavigate('directory')}
            className={`cursor-pointer whitespace-nowrap shrink-0 py-1 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rose-500 ${
              activeView === 'directory' ? 'text-white underline decoration-rose-500 decoration-2 underline-offset-8' : ''
            }`}
          >
            Explorar
          </button>
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className={`cursor-pointer whitespace-nowrap shrink-0 py-1 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rose-500 ${
              activeView === 'studio' ? 'text-white underline decoration-rose-500 decoration-2 underline-offset-8' : ''
            }`}
          >
            Estudio
          </button>
          <button
            type="button"
            onClick={onOpenJoinModal}
            className="cursor-pointer whitespace-nowrap shrink-0 py-1 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rose-500"
          >
            Unirse por código
          </button>
          <button
            type="button"
            onClick={() => onNavigate('guide')}
            className={`cursor-pointer whitespace-nowrap shrink-0 py-1 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rose-500 ${
              activeView === 'guide' ? 'text-white underline decoration-rose-500 decoration-2 underline-offset-8' : ''
            }`}
          >
            Guía técnica
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className="cursor-pointer whitespace-nowrap shrink-0 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-400"
          >
            {isLiveBroadcaster ? 'Volver al estudio' : 'Transmitir en vivo'}
          </button>
        </div>
      </div>
    </header>
  );
}
