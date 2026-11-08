<template>
<view class="screen detail-page">
  <TVNavigation v-if="TV_BUILD" :active="tvActive" :focus-request="focusRequest"/>
  <view class="row between detail-toolbar"><button id="tv-detail-back" :data-sn-down="TV_BUILD?playbackTarget:undefined" class="quiet" @click="back">‹ 返回</button><button :data-sn-down="TV_BUILD?playbackTarget:undefined" class="quiet" :disabled="busy" @click="refresh">刷新</button></view>
  <view v-if="busy&&!detail" class="empty">正在加载影视资料…</view><view v-if="error" class="notice error">{{error}}</view>
  <template v-if="detail">
    <view class="hero row">
      <PosterImage class="poster" :src="detail.poster" :title="detail.title" :cache-key="detail.sourceId+':'+detail.id" eager/>
      <view class="hero-copy">
        <view v-if="TV_BUILD" class="tv-detail-heading"><text class="title">{{detail.title}}</text><text class="hint">{{[detail.year,detail.categories.map(x=>x.name).join(' · '),detail.remarks].filter(Boolean).join(' · ')}}</text><button id="tv-favorite" data-sn-up="#tv-detail-back" :data-sn-down="detail.synopsis?'#tv-synopsis':playbackTarget" class="secondary favorite" @click="toggleFavorite">{{favorite?'✓ 已加入追剧':'＋ 加入追剧'}}</button></view>
        <template v-else><text class="eyebrow">{{detail.categories.map(x=>x.name).join(' · ')}}</text><text class="title">{{detail.title}}</text><text class="hint">{{detail.year}} {{detail.remarks}}</text></template>
        <view v-if="TV_BUILD&&detail.synopsis" class="tv-synopsis-section"><text class="hint synopsis-label">剧情简介 · 上下键可滚动</text><view id="tv-synopsis" class="tv-synopsis" data-tv-focusable data-tv-scrollable role="region" aria-label="剧情简介" data-sn-up="#tv-favorite" :data-sn-down="playbackTarget"><text>{{detail.synopsis}}</text></view></view>
        <view v-if="!TV_BUILD" class="hero-actions"><button class="secondary favorite" @click="toggleFavorite">{{favorite?'✓ 已加入追剧':'＋ 加入追剧'}}</button></view>
      </view>
    </view>
    <view v-if="resume" class="card resume"><text>上次看到 {{resume.episodeLabel}}</text><text class="hint">{{formatTime(resume.position)}}</text><button id="tv-resume" data-tv-id="tv-resume" :data-tv-default="TV_BUILD" :data-sn-up="TV_BUILD?(detail.synopsis?'#tv-synopsis':'#tv-favorite'):undefined" :data-sn-down="TV_BUILD?'#tv-detail-source':undefined" class="primary full" @click="continueWatching">继续观看</button></view>
    <view class="row between section-heading"><view><text class="section-title">选集播放</text><text class="hint">当前查看：{{sourceById(sourceId)?.name||sourceId}}<template v-if="preferredName"> · 本片已记住：{{preferredName}}</template></text></view><button id="tv-detail-source" :data-tv-default="TV_BUILD&&!resume&&!episodes.length" :data-sn-up="TV_BUILD?(resume?'#tv-resume':detail.synopsis?'#tv-synopsis':'#tv-favorite'):undefined" :data-sn-down="TV_BUILD?(detail.routes.length>1?'#tv-route-first':'#tv-episodes-first'):undefined" class="secondary" @click="pickerOpen=true">{{TV_BUILD?'换源 / 查找其他源':'查找其他源'}}</button></view>
    <view v-if="detail.routes.length>1" class="route-row"><button v-for="(route,index) in detail.routes" :key="route.id" :id="index===0?'tv-route-first':undefined" :data-sn-up="TV_BUILD?'#tv-detail-source':undefined" :data-sn-down="TV_BUILD?'#tv-episodes-first':undefined" :class="['route',{selected:route.id===routeId}]" @click="routeId=route.id">{{/m3u8/i.test(route.name)?'高清线路':route.name}}</button></view>
    <view v-if="!episodes.length" class="notice">这个资源暂时没有可播放的剧集</view>
    <view class="episode-grid"><button v-for="(episode,index) in episodes" :key="episode.key" :id="index===0?'tv-episodes-first':undefined" :data-tv-default="TV_BUILD&&!resume&&index===0" :data-sn-up="TV_BUILD&&index<6?(detail.routes.length>1?'#tv-route-first':'#tv-detail-source'):undefined" :data-tv-id="'episode-'+episode.key" :class="['episode',{watched:resume?.episodeKey===episode.key&&resume?.routeId===episode.routeId}]" @click="choose(episode)">{{episode.label}}</button></view>
    <view v-if="!TV_BUILD&&detail.synopsis" class="section-heading"><text class="section-title">剧情简介</text><text class="synopsis">{{detail.synopsis}}</text></view><text v-if="!TV_BUILD&&detail.cast.length" class="hint">主演：{{detail.cast.join('、')}}</text>
  </template>
  <SourcePicker v-if="pickerOpen&&detail" ref="pickerView" :detail="detail" :episode="resumeEpisode" :position="resume?.position||0" @select="selectResource" @close="pickerOpen=false"/>
</view>
</template>
<script setup lang="ts">
import TVNavigation from '@/components/TVNavigation.vue'
import SourcePicker from '@/components/SourcePicker.vue'
import {TV_BUILD} from '@/platform/target'
import {useTVPage} from '@/platform/tv-page'
import PosterImage from '@/components/PosterImage.vue'
import {AbortController} from '@/platform/cancellation'
import {computed,ref,nextTick} from 'vue'
import {onLoad,onShow,onHide,onUnload,onBackPress} from '@dcloudio/uni-app'
import {directRoutes,type DramaDetail,type Episode} from '@/domain/catalog'
import type {WatchProgress} from '@/domain/playback'
import {resumePosition} from '@/domain/playback'
import {loadDetail} from '@/services/catalog'
import {catalogCache,library} from '@/services/library'
import {sourceById,sourceState} from '@/services/source-store'
import {formatTime,notify} from '@/services/device'
import {playQueue} from '@/services/play-queue'
import {workSelections} from '@/services/work-selections'
import type {PickerSelection} from '@/services/source-picker'
const tvActive=useTVPage(),detail=ref<DramaDetail>(),busy=ref(false),error=ref(''),favorite=ref(false),routeId=ref(''),resume=ref<WatchProgress>(),pickerOpen=ref(false),preferredName=ref('')
const focusRequest=ref<{id:string;token:number}>();let focusToken=0,initialFocusPending=true,visible=true
const playbackTarget=computed(()=>resume.value?'#tv-resume':episodes.value.length?'#tv-episodes-first':'#tv-detail-source')
const pickerView=ref<{back:()=>void}>()
const episodes=computed(()=>detail.value?.routes.find(route=>route.id===routeId.value)?.episodes||[])
const resumeEpisode=computed<Episode|undefined>(()=>resume.value?{key:resume.value.episodeKey,label:resume.value.episodeLabel,routeId:resume.value.routeId,url:'',index:0}:directRoutes(detail.value!)[0]?.episodes[0])
let id='',sourceId='',generation=0,controller:AbortController|undefined,disposed=false,viewSource=false
onBackPress(()=>{if(pickerOpen.value){pickerView.value?.back();return true}return false})
onHide(()=>{visible=false;generation++;controller?.abort();busy.value=false;pickerOpen.value=false})
onLoad(query=>{id=String(query?.id||'');sourceId=String(query?.source||sourceState.defaultSourceId);viewSource=query?.viewSource==='1';applyPreferred();detail.value=catalogCache.detail(sourceId,id);if(detail.value&&!detail.value.routes.some(route=>route.id===routeId.value))routeId.value=directRoutes(detail.value)[0]?.id||'';void refresh()})
onShow(()=>{visible=true;if(!viewSource&&applyPreferred())void refresh();updateLibrary()})
onUnload(()=>{disposed=true;generation++;controller?.abort()})
function applyPreferred(){if(viewSource)return false;const selection=workSelections.get({sourceId,id});if(!selection||selection.preferred.sourceId===sourceId&&selection.preferred.id===id)return false;sourceId=selection.preferred.sourceId;id=selection.preferred.id;routeId.value=selection.routeId;detail.value=catalogCache.detail(sourceId,id);return true}
function updateLibrary(){const ref={sourceId,id};resume.value=library.progress().find(row=>workSelections.key(row.item)===workSelections.key(ref));favorite.value=!!detail.value&&library.isFavorite(detail.value);const selected=workSelections.get(ref);preferredName.value=selected&&(selected.preferred.sourceId!==sourceId||selected.preferred.id!==id)?sourceById(selected.preferred.sourceId)?.name||selected.preferred.sourceId:'';queueInitialFocus()}
function queueInitialFocus(){if(!TV_BUILD||!detail.value||!initialFocusPending||!visible)return;void nextTick(()=>{if(!visible||disposed||!initialFocusPending)return;focusRequest.value={id:resume.value?'tv-resume':episodes.value[0]?'episode-'+episodes.value[0].key:'tv-detail-source',token:++focusToken};initialFocusPending=false})}
async function refresh(){const source=sourceById(sourceId);if(!source){error.value='片库配置暂不可用，请手动查找其他源';return}const current=++generation;controller?.abort();controller=new AbortController();busy.value=true;error.value='';try{const value=await loadDetail(source,id,controller.signal);if(disposed||current!==generation)return;detail.value=value;if(!value.routes.some(route=>route.id===routeId.value)){const remembered=workSelections.get(value)?.routeId;routeId.value=value.routes.find(route=>route.id===remembered)?.id||directRoutes(value)[0]?.id||''};updateLibrary()}catch(e){if(!disposed&&current===generation)error.value=(e as Error).message}finally{if(current===generation)busy.value=false}}
function choose(episode:Episode,position?:number){if(!detail.value)return;generation++;controller?.abort();const source=sourceById(sourceId);if(!source)return;const old=resume.value,seconds=position??(old?.sourceId===sourceId&&old.vodId===id&&old.routeId===episode.routeId&&old.episodeKey===episode.key?resumePosition(old.position,old.duration,old.ended):0);playQueue.set({source:{...source},detail:detail.value,episode,position:seconds,original:detail.value,rememberSource:true});uni.navigateTo({url:'/pages/player/player'})}
async function continueWatching(){const old=resume.value;if(!old||!detail.value)return;const current=++generation;controller?.abort();controller=new AbortController();const source=sourceById(old.sourceId);if(!source){notify('已记住来源暂不可用，请手动换源');return}try{const value=old.sourceId===sourceId&&old.vodId===id?detail.value:await loadDetail(source,old.vodId,controller.signal);if(disposed||current!==generation)return;const found=value.routes.find(route=>route.id===old.routeId)?.episodes.find(episode=>episode.key===old.episodeKey);if(!found){notify('上次观看的剧集暂时缺失，请选集或换源');return}playQueue.set({source:{...source},detail:value,episode:found,position:resumePosition(old.position,old.duration,old.ended)});uni.navigateTo({url:'/pages/player/player'})}catch(e){if(!disposed&&current===generation)notify((e as Error).message)}}
function selectResource(selection:PickerSelection){
  if(!detail.value)return
  const source=sourceById(detail.value.sourceId),old=resume.value
  const same=old?.sourceId===detail.value.sourceId&&old.vodId===detail.value.id
  const originalEpisode=same?directRoutes(detail.value).flatMap(route=>route.episodes).find(episode=>episode.routeId===old.routeId&&episode.key===old.episodeKey):undefined
  const episode=originalEpisode||episodes.value[0]||directRoutes(detail.value)[0]?.episodes[0]
  const previous=source&&episode?{source:{...source},detail:detail.value,episode,position:originalEpisode&&old?resumePosition(old.position,old.duration,old.ended):0}:undefined
  playQueue.set({...selection,original:detail.value,rememberSource:true,previous});pickerOpen.value=false;uni.navigateTo({url:'/pages/player/player'})
}
function toggleFavorite(){if(detail.value){favorite.value=library.toggleFavorite(detail.value);notify(favorite.value?'已加入追剧':'已移出追剧')}}
function back(){uni.navigateBack({fail:()=>uni.reLaunch({url:'/pages/index/index'})})}
</script>
<style scoped>.hero,.route-row{gap:0}.hero .poster{margin-right:18px}.route-row .route{margin-right:8px;margin-bottom:8px}</style>
<style scoped>.detail-page{padding-top:calc(10px + var(--status-bar-height,24px))}.hero{align-items:flex-start;gap:18px;margin:18px 0 25px}.poster{width:110px;height:156px;flex-shrink:0;border-radius:10px;background:var(--ft-soft)}.hero-copy{flex:1;min-width:0;padding-top:5px}.hero-copy .title{font-size:23px;margin:9px 0}.hero-actions{display:flex;margin-top:12px}.favorite{display:inline-flex;align-items:center;justify-content:center;width:auto;font-size:12px;padding:8px 12px;margin:0}.resume{margin:20px 0}.full{width:100%;margin-top:12px;padding:11px}.episode-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.episode{text-align:left;background:white;border:1px solid var(--ft-border);padding:12px 9px;font-size:12px}.episode.watched{color:var(--ft-accent);border-color:var(--ft-accent)}.route-row{display:flex;gap:8px;margin-bottom:15px;flex-wrap:wrap}.route{padding:7px 10px;font-size:12px;background:var(--ft-soft)}.route.selected{background:var(--ft-accent);color:white}.synopsis{display:block;margin:10px 0 20px;color:var(--ft-muted);font-size:14px;line-height:1.9}.empty{padding:55px 0;text-align:center;color:var(--ft-muted)}</style>

<style scoped>.section-heading>view{flex:1;min-width:0;margin-right:12px}.section-heading>.secondary{flex-shrink:0;white-space:nowrap}</style>
