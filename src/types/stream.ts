export type SceneMode = 'camera' | 'screen' | 'pip' | 'split' | 'pause';

export type ReactionKind = 'applause' | 'fire' | 'heart' | 'spark';

export interface StreamSummary {
  id: string;
  title: string;
  hostName: string;
  category: string;
  resolution: '720p' | '1080p';
  startedAt: number;
  viewerCount: number;
  thumbnail: string | null;
}

export interface ChatMessage {
  id: string;
  sender: string;
  role: 'host' | 'viewer';
  text: string;
  timestamp: number;
}

export interface ReactionEvent {
  id: string;
  kind: ReactionKind;
  sender: string;
  timestamp: number;
}

export interface StudioPreset {
  id: string;
  title: string;
  category: string;
  hostName: string;
  lowerThirdName: string;
  lowerThirdRole: string;
  posterUrl: string;
}
