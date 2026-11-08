<template><view class="player-page" :class="{'native-player-host':nativePlayer&&!error||returning}"><template v-if="!returning&&(!nativePlayer||error)"><TVNavigation v-if="TV_BUILD" :active="tvActive"/><text class="player-symbol">▶</text><text>{{queue?.detail.title||'播放'}}</text><text class="hint">{{queue?.source.name}} · {{queue?.episode.label}}</text><text class="status">{{error||status}}</text><view class="actions"><button v-if="error" class="primary" @click="retry">重试</button><button class="secondary" @click="openPicker">换源</button><button v-if="previousQueue" class="secondary" @click="returnToPrevious">返回原来源</button><button class="secondary" @click="back">返回选集</button></view><SourcePickerView v-if="fallbackPicker&&queue" :detail="queue.detail" :episode="queue.episode" :position="lastEvent?.position||queue.position||0" @select="switchTo" @close="fallbackPicker=false"/></template></view></template>
<script setup lang="ts">
import TVNavigation from '@/components/TVNavigation.vue'
import SourcePickerView from '@/components/SourcePicker.vue'
import {TV_BUILD} from '@/platform/target'
import {useTVPage} from '@/platform/tv-page'
import {setTitlePlayback} from '@/services/title-index'
import {ref} from 'vue'
import {onReady,onUnload,onLoad} from '@dcloudio/uni-app'
import type {PlaybackEvent} from '@/domain/playback'
import {playQueue,sourceSwitchPrevious,type PlayQueue} from '@/services/play-queue'
import {player,hasNativePlayer,type PlayRequest} from '@/platform/player'
import {playRequest} from '@/services/player-request'
import {library} from '@/services/library'
import {sourceState,sourceById} from '@/services/source-store'
import {loadDetail} from '@/services/catalog'
import {workSelections} from '@/services/work-selections'
import {directRoutes} from '@/domain/catalog'
import {SourcePicker,type PickerSelection} from '@/services/source-picker'
import {adjacentEpisode,EpisodeCompletion} from '@/domain/episode-navigation'
const tvActive=useTVPage(),completion=new EpisodeCompletion()
const queue=ref(playQueue.get()),error=ref(''),status=ref('正在准备视频…'),fallbackPicker=ref(false),previousQueue=ref<PlayQueue|undefined>(queue.value?.previous),returning=ref(false)
const nativePlayer=hasNativePlayer()
let request:PlayRequest|undefined,disposed=false,generation=0,lastWrite=0,lastEvent:PlaybackEvent|undefined,off:()=>void=()=>{},picker:SourcePicker|undefined
let setup=Promise.resolve()
onLoad(query=>{if(query?.id)setup=(async()=>{const source=sourceById(String(query.source||sourceState.defaultSourceId));if(!source)return;const detail=await loadDetail(source,String(query.id)),episode=directRoutes(detail).flatMap(route=>route.episodes).find(episode=>episode.key===String(query.episode))||directRoutes(detail)[0]?.episodes[0];if(episode)queue.value={source,detail,episode}})();if(TV_BUILD)setTitlePlayback(true)})
onReady(()=>{off=player.listen(onEvent);void setup.then(async()=>{await start();if(queue.value?.picker)openPicker()}).catch(e=>{error.value=(e as Error).message})})
onUnload(()=>{if(TV_BUILD)setTitlePlayback(false);disposed=true;generation++;picker?.dispose();off();if(!returning.value)player.close()})
async function start(){
  if(!queue.value){error.value='请先选择要播放的剧集';return}
  const current=++generation;picker?.dispose();picker=undefined;lastEvent=undefined;lastWrite=0;error.value=''
  request=playRequest(queue.value.source,queue.value.detail,queue.value.episode,queue.value.position||0)
  request.canReturn=!!previousQueue.value;request.rememberSource=queue.value.rememberSource
  try{await player.open(request)}catch(e){if(!disposed&&current===generation)error.value=(e as Error).message}
}
function save(event:PlaybackEvent){if(!request||queue.value?.rememberSource||!event.metrics.firstFrame)return;library.saveProgress({...request.progress,position:event.position,duration:event.duration,updatedAt:Date.now(),ended:event.state==='ended'})}
function currentPosition(){return lastEvent?.metrics.firstFrame?lastEvent.position:queue.value?.position||0}
function onEvent(event:PlaybackEvent){
  if(disposed||returning.value||!request||event.sessionId!==request.sessionId)return
  const before=lastEvent;lastEvent=event;sourceState.online=event.online
  if(queue.value?.rememberSource&&event.metrics.firstFrame&&event.state!=='error'){
    try{workSelections.remember(queue.value.original||queue.value.detail,queue.value.detail,queue.value.episode.routeId);queue.value={...queue.value,rememberSource:false};playQueue.set(queue.value);status.value='已记住本片播放源';lastWrite=0}catch(e){error.value=(e as Error).message}
  }
  const now=Date.now();if(now-lastWrite>=5000||(before?.state!==event.state&&['paused','ended','error'].includes(event.state))){save(event);lastWrite=now}
  if(event.action==='sourcePicker'){openPicker();return}
  if(event.action==='sourcePickerAction'&&event.picker){picker?.handle(event.picker);return}
  if(event.action==='close'||event.action==='episodes'){back();return}
  if(event.action==='next'||event.action==='previous'){void change(event.action==='next'?1:-1);return}
  if(event.action==='previousSource'){returnToPrevious();return}
  if(event.action==='retry'){retry();return}
  if(event.state==='ended'){if(!picker&&completion.take(event,request.sessionId))void change(1);return}
  if(event.state==='error'){error.value='视频暂时无法播放，可以重试或手动换源';status.value=error.value}
}
function retry(){if(queue.value)queue.value={...queue.value,position:currentPosition()};void start()}
function openPicker(){
  if(!queue.value||!request||picker||disposed)return
  if(lastEvent)save(lastEvent)
  if(!hasNativePlayer()){fallbackPicker.value=true;return}
  const session=request.sessionId,current=generation
  picker=new SourcePicker(queue.value.detail,queue.value.episode,currentPosition(),model=>{if(!disposed&&current===generation&&request?.sessionId===session)void player.renderPicker(session,model).catch(e=>{error.value=e.message;picker?.cancel()})},selection=>{picker=undefined;switchTo(selection)},()=>{const id=picker?.id;picker=undefined;if(id)void player.closePicker(session,id).catch(()=>{})})
  picker.open()
}
function switchTo(selection:PickerSelection){
  if(!queue.value||disposed)return
  if(lastEvent)save(lastEvent)
  previousQueue.value=sourceSwitchPrevious(queue.value,previousQueue.value,currentPosition())
  queue.value={...selection,original:queue.value.original||queue.value.detail,rememberSource:true};playQueue.set(queue.value);fallbackPicker.value=false;void start()
}
function returnToPrevious(){if(!previousQueue.value)return;queue.value={...previousQueue.value,original:queue.value?.original||queue.value?.detail||previousQueue.value.detail,rememberSource:true};previousQueue.value=undefined;playQueue.set(queue.value);void start()}
async function change(delta:number){if(!queue.value||picker)return;const episode=adjacentEpisode(queue.value.detail,queue.value.episode,delta);if(!episode){if(delta>0&&lastEvent?.state==='ended')back();return}if(lastEvent&&lastEvent.state!=='ended')save(lastEvent);queue.value={...queue.value,episode,position:0};playQueue.set(queue.value);await start()}
async function back(){if(disposed||returning.value)return;returning.value=true;if(lastEvent)save(lastEvent);generation++;picker?.dispose();picker=undefined;await player.close();uni.navigateBack({animationType:'none',animationDuration:0,fail:()=>uni.reLaunch({url:'/pages/index/index'})})}
</script>
<style scoped>.player-page{position:fixed;inset:0;background:#101820;color:#edf6fa;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:15px;padding:30px;text-align:center}.player-symbol{font-size:40px;color:#8fc9e2}.player-page .hint{color:#a5c6d6}.status{font-size:13px;color:#bfd2dc}.actions{display:flex;gap:12px;flex-wrap:wrap}.actions button{padding:12px 20px;font-size:13px}</style>

<style scoped>.player-page.native-player-host{background:transparent;pointer-events:none;visibility:hidden}</style>
