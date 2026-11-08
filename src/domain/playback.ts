import type { CatalogItem, MediaRef } from './catalog'
export type PlaybackState = 'loading' | 'ready' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error'
export interface WatchProgress extends MediaRef { item: CatalogItem; episodeLabel: string; position: number; duration: number; updatedAt: number; ended: boolean }
export interface PlaybackMetrics {
  effectiveSeconds: number; rebufferCount: number; rebufferMs: number; width: number; height: number
  networkMultiple?: number; bufferedSeconds: number; droppedFrames: number; finalUrl?: string; firstFrame?: boolean; stallEligible?: boolean
}
export interface PlaybackEvent {
  sessionId: string; state: PlaybackState; position: number; duration: number; metrics: PlaybackMetrics
  action?: 'previous' | 'next' | 'episodes' | 'seek' | 'close' | 'retry' | 'sourcePicker' | 'sourcePickerAction' | 'previousSource'; picker?: {id:string;kind:'search'|'pick'|'back'|'cancel';query?:string;rowId?:string}; message?: string; code?: string; online: boolean; at: number
}
export function resumePosition(position: number, duration: number, ended = false) {
  if (ended || !Number.isFinite(position) || position < 3) return 0
  if (duration > 0 && position >= duration - 1) return 0
  return position
}
