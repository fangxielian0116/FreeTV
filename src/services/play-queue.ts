import type { DramaDetail, Episode, SourceDefinition } from '@/domain/catalog'
export interface PlayQueue { source: SourceDefinition; detail: DramaDetail; episode: Episode; position?: number; original?: DramaDetail; rememberSource?: boolean; picker?: boolean; previous?: PlayQueue }
export function sourceSwitchPrevious(current:PlayQueue,previous:PlayQueue|undefined,position:number){
  // A failed, uncommitted candidate must not replace the last source the user can return to.
  return current.rememberSource&&previous?previous:{...current,position}
}
let current: PlayQueue | undefined
export const playQueue = { get: () => current, set: (queue: PlayQueue) => { current = queue }, clear: () => { current = undefined } }
