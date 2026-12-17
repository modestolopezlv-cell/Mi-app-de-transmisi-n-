import type { StudioPreset } from '../types/stream';

export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

export const STUDIO_STANDBY_IMAGE = '/src/assets/images/studio_standby_backdrop_1797468333366.jpg';
export const MUSIC_SESSION_IMAGE = '/src/assets/images/stream_music_session_1797468333164.jpg';
export const CREATIVE_DESK_IMAGE = '/src/assets/images/stream_creative_desk_1797468332670.jpg';

export const STUDIO_PRESETS: StudioPreset[] = [
  {
    id: 'music-live',
    title: 'Sesión acústica desde el estudio',
    category: 'Música en vivo',
    hostName: 'Clara Mendoza',
    lowerThirdName: 'Clara Mendoza',
    lowerThirdRole: 'Sesión acústica en directo',
    posterUrl: MUSIC_SESSION_IMAGE,
  },
  {
    id: 'creative-desk',
    title: 'Taller abierto de diseño y desarrollo',
    category: 'Tecnología y Diseño',
    hostName: 'Mateo Rivera',
    lowerThirdName: 'Mateo Rivera',
    lowerThirdRole: 'Arquitectura y prototipado en vivo',
    posterUrl: CREATIVE_DESK_IMAGE,
  },
];

export const STREAM_CATEGORIES = [
  'General',
  'Tecnología y Diseño',
  'Música en vivo',
  'Educación y Talleres',
  'Videojuegos',
  'Podcast y Debate',
  'Eventos',
];

export function getWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

export function formatDuration(startedAt: number, now = Date.now()): string {
  const totalSeconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function formatClockTime(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
  });
}
