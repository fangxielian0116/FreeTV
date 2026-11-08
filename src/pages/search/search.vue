<template><view class="screen" :class="{'tv-search-page':TV_BUILD,'tv-search-editor':TV_BUILD&&!resultsMode}">
  <TVNavigation v-if="TV_BUILD" :active="tvActive" :focus-request="focusRequest" :query-blur-request="queryBlurRequest"/>
  <view v-if="TV_BUILD" class="tv-back-row"><button class="quiet" @click="back">‹ 返回</button><text class="section-title">{{resultsMode?'搜索结果':'搜索影视'}}</text><button v-if="resultsMode" class="secondary" data-tv-id="edit-search" @click="editSearch">修改搜索</button></view>
  <TVSearch v-if="TV_BUILD&&!resultsMode" ref="tvSearch" v-model="input" @search="search" @blur-query="queryBlurRequest++"/>
  <SearchBar v-else-if="!TV_BUILD" v-model="input" placeholder="搜索想看的影视" @search="search"/>
  <template v-if="!TV_BUILD||resultsMode">
    <view v-if="TV_BUILD" class="tv-results-heading"><text class="title">“{{keyword}}”</text><text class="hint">{{busy?'正在查找相关影视…':error?'本次搜索未完成':items.length?'已找到 '+items.length+' 部'+(next?' · 下方可加载更多':''):'试试别名或更短的关键词'}}</text></view>
    <view v-if="error" class="notice error">{{error}}<button class="secondary" data-tv-id="retry-search" @click="retry">重试搜索</button></view>
    <view v-if="busy&&!items.length" class="empty">正在查找…</view><view v-else-if="showNoResults" class="empty"><text>暂时没有找到相关影视</text><text class="hint">试试别名或更短的关键词</text><button v-if="TV_BUILD" class="secondary" @click="editSearch">换个关键词</button></view>
    <text v-if="searched" class="section-title">{{currentSource().name}} · 默认片库</text><view class="drama-grid"><DramaCard v-for="(item,index) in items" :key="itemKey(item)" :item="item" :eager="index<(TV_BUILD?6:2)" @open="open"/></view><button v-if="next" data-tv-id="more-default-source" class="secondary full" :disabled="busy" @click="more">加载更多</button><button v-if="searched&&!expanded" class="secondary full" data-tv-id="expand-sources" @click="continueSearch">搜索其他源</button>
    <view v-if="expanded" class="other-search-status hint">{{otherPending?'正在查找其他片源（'+(otherGroups.length-otherPending)+'/'+otherGroups.length+'）':visibleOtherGroups.length?'找到'+visibleOtherGroups.length+'个其他来源':'没有找到其他来源的资源'}}<button v-if="failedOtherGroups.length&&!otherPending" class="quiet" data-tv-id="retry-other-sources" @click="retryFailedOthers">重试失败的查询</button></view>
    <view v-for="group in visibleOtherGroups" :key="group.source.id" class="other-source"><text class="section-title">{{group.source.name}}</text><view v-if="group.status==='loading'||group.status==='waiting'" class="hint">{{group.status==='loading'?'正在查找…':'等待查找…'}}</view><view v-if="group.error" class="notice error">{{group.error}}<button :data-tv-id="'retry-source-'+group.source.id" class="secondary" @click="loadOther(group)">重试此来源</button></view><text v-if="group.status==='done'&&!group.items.length" class="hint">此来源未找到相关影视</text><view class="drama-grid"><DramaCard v-for="(item,index) in group.items" :key="itemKey(item)" :item="item" :eager="index<2" @open="open"/></view><button v-if="group.next" :data-tv-id="'more-source-'+group.source.id" class="secondary full" :disabled="group.status==='loading'" @click="loadOther(group,group.next)">加载此来源更多结果</button></view>
  </template>
</view></template>
<script setup lang="ts">
import TVNavigation from '@/components/TVNavigation.vue'
import {TV_BUILD} from '@/platform/target'
import {useTVPage} from '@/platform/tv-page'
const tvActive=useTVPage()
import TVSearch from '@/components/TVSearch.vue'
import {rememberTitleSearch} from '@/services/title-index'

import SearchBar from '@/components/SearchBar.vue'
import {readSearchQuery} from '@/domain/search-query'
import {AbortController} from '@/platform/cancellation'
import {ref,computed,nextTick} from 'vue';import {onBackPress,onLoad,onShow,onHide,onUnload} from '@dcloudio/uni-app';import DramaCard from '@/components/DramaCard.vue';import {itemKey,type CatalogItem} from '@/domain/catalog';import {searchCatalog} from '@/services/catalog';import {sourceState,currentSource,selectableSources} from '@/services/source-store'
import {searchGroups,searchGroup,searchSources,visibleSearchGroups,type SourceSearchGroup} from '@/services/source-search'
const input=ref(''),items=ref<CatalogItem[]>([]),busy=ref(false),error=ref(''),next=ref<number|null>(null);let keyword='',generation=0,controller:AbortController|undefined
const otherGroups=ref<SourceSearchGroup[]>([]),expanded=ref(false);let otherController:AbortController|undefined
const visibleOtherGroups=computed(()=>visibleSearchGroups(otherGroups.value)),otherPending=computed(()=>otherGroups.value.filter(group=>group.status==='waiting'||group.status==='loading').length),failedOtherGroups=computed(()=>otherGroups.value.filter(group=>group.status==='error'))
let retryingOthers=false
const searched=ref(false),resultsMode=ref(false),focusRequest=ref<{id:string;token:number}>()
const settled=ref(false),showNoResults=computed(()=>searched.value&&settled.value&&!busy.value&&!error.value&&!items.value.length)
let focusToken=0
let displayedSource=''
const tvSearch=ref<{handleBack?:()=>boolean}>()
const queryBlurRequest=ref(0)
if(TV_BUILD)onBackPress(()=>tvSearch.value?.handleBack?.()===true)
onHide(()=>{generation++;controller?.abort();cancelOthers();busy.value=false})
onShow(()=>{if(displayedSource&&displayedSource!==sourceState.defaultSourceId){otherController?.abort();otherGroups.value=[];expanded.value=false;items.value=[];next.value=null;void load()}})
onLoad(query=>{input.value=readSearchQuery(query);if(input.value.trim())search()});onUnload(()=>{generation++;controller?.abort();otherController?.abort()})
async function load(page=1,continueSearch=false,focusResults=false){if(!keyword)return;const current=++generation;controller?.abort();controller=new AbortController();busy.value=true;settled.value=false;error.value='';try{const result=await searchCatalog(keyword,{page,signal:controller.signal,canCommit:()=>generation===current});if(current!==generation)return;displayedSource=result.source.id;items.value=page===1?result.page.items:[...items.value,...result.page.items];next.value=result.page.next;settled.value=true}catch(e){if(current===generation)error.value=(e as Error).message}finally{if(current===generation){busy.value=false;if(TV_BUILD&&focusResults&&resultsMode.value){await nextTick();focusRequest.value={id:items.value[0]?'drama-'+itemKey(items.value[0]):error.value?'retry-search':'edit-search',token:++focusToken}}}}}
function back(){uni.navigateBack({fail:()=>uni.reLaunch({url:'/pages/index/index'})})}
function editSearch(){generation++;controller?.abort();cancelOthers();busy.value=false;resultsMode.value=false;focusRequest.value=undefined}
function search(){const value=input.value.trim();if(!value)return;otherController?.abort();otherGroups.value=[];expanded.value=false;keyword=value;searched.value=true;resultsMode.value=true;next.value=null;if(TV_BUILD)rememberTitleSearch(value);items.value=[];void load(1,false,true)}function retry(){void load(1,false,true)}function more(){if(next.value)void load(next.value)}function continueSearch(){if(!keyword||expanded.value)return;expanded.value=true;otherController=new AbortController();otherGroups.value=searchGroups(selectableSources().filter(source=>source.id!==currentSource().id));void searchSources(otherGroups.value,keyword,otherController.signal,()=>{otherGroups.value=[...otherGroups.value]})}
async function retryFailedOthers(){if(retryingOthers)return;retryingOthers=true;if(!otherController||otherController.signal.aborted)otherController=new AbortController();try{await searchSources(failedOtherGroups.value,keyword,otherController.signal,()=>{otherGroups.value=[...otherGroups.value]})}finally{retryingOthers=false}}
function cancelOthers(){otherController?.abort();for(const group of otherGroups.value)if(group.status==='loading'||group.status==='waiting'){group.status='error';group.error='查询已中断，可重试'}}
async function loadOther(group:SourceSearchGroup,page=group.items.length?(group.next||1):1){if(group.status==='loading')return;if(!otherController||otherController.signal.aborted)otherController=new AbortController();const task=searchGroup(group,keyword,otherController.signal,page);otherGroups.value=[...otherGroups.value];await task;otherGroups.value=[...otherGroups.value]}function open(item:CatalogItem){uni.navigateTo({url:`/pages/detail/detail?source=${item.sourceId}&id=${encodeURIComponent(item.id)}&viewSource=1`})}
</script>

<style scoped>.drama-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 15px}.empty{display:flex;flex-direction:column;gap:8px;text-align:center;padding:50px 0;color:var(--ft-muted)}.full{width:100%;margin-top:12px}.other-source{margin-top:24px;padding-top:15px;border-top:1px solid var(--ft-border)}</style>
<style scoped>
.tv-search-editor {
  box-sizing: border-box;
  height: 100vh;
  overflow: hidden;
}
</style>
<style scoped>.tv-search-page .tv-back-row{align-items:center;margin-bottom:calc(14 * var(--tv-unit))}.tv-search-page .tv-back-row>.section-title{margin-right:auto;margin-left:calc(20 * var(--tv-unit))}.tv-results-heading{display:flex;align-items:baseline;gap:calc(20 * var(--tv-unit));margin-bottom:calc(18 * var(--tv-unit))}.tv-results-heading>.title{max-width:65%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tv-search-page .empty{padding:calc(55 * var(--tv-unit)) 0}.tv-search-page .empty button{align-self:center;margin-top:calc(16 * var(--tv-unit))}</style>
