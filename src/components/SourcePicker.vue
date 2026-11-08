<template><view class="source-picker-mask" @click.self="picker?.cancel()"><view class="source-picker-sheet tv-modal" role="dialog" aria-label="更换片源"><view class="row between picker-heading"><text class="section-title">{{model?.title}}</text><button data-tv-id="picker-close" class="quiet" @click="back">{{model?.stage==='episodes'?'返回候选':'关闭'}}</button></view><view class="row picker-query"><input v-model="query" class="field" placeholder="输入片名或其他名称" confirm-type="search" @confirm="search"/><button data-tv-id="picker-search" class="primary" @click="search">搜索</button></view><text class="hint picker-hint">{{model?.hint}}</text><scroll-view scroll-y class="picker-results"><template v-for="row in model?.rows" :key="row.id"><view v-if="row.heading" class="picker-group"><text>{{row.label}}</text></view><view v-else-if="row.disabled" class="picker-status hint"><text>{{row.label}}</text></view><button v-else :data-tv-id="'source-picker-'+row.id" :class="['picker-result',{'picker-action':!row.id.startsWith('item:')&&!row.id.startsWith('episode:')&&row.id!=='resume'}]" @click="pick(row.id)"><text>{{row.label}}</text><text v-if="row.detail" class="hint">{{row.detail}}</text></button></template></scroll-view></view></view></template>
<script setup lang="ts">
import {ref,onMounted,onBeforeUnmount} from 'vue'
import type {DramaDetail,Episode} from '@/domain/catalog'
import {SourcePicker,type PickerModel,type PickerSelection} from '@/services/source-picker'
const props=defineProps<{detail:DramaDetail;episode?:Episode;position?:number}>(),emit=defineEmits<{select:[selection:PickerSelection];close:[]}>()
const model=ref<PickerModel>(),query=ref('');let picker:SourcePicker|undefined
onMounted(()=>{picker=new SourcePicker(props.detail,props.episode,props.position||0,value=>{if(!model.value||model.value.query!==value.query)query.value=value.query;model.value=value},value=>emit('select',value),()=>emit('close'));picker.open()})
onBeforeUnmount(()=>picker?.dispose())
function search(){if(model.value)picker?.handle({id:model.value.id,kind:'search',query:query.value})}
function pick(rowId:string){if(model.value)picker?.handle({id:model.value.id,kind:'pick',rowId})}
function back(){if(model.value)picker?.handle({id:model.value.id,kind:'back'})}
defineExpose({back})
</script>
<style scoped>
.source-picker-mask{position:fixed;inset:0;z-index:200;background:#101820aa;display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box}
.source-picker-sheet{display:flex;flex-direction:column;width:100%;max-width:900px;height:86vh;max-height:800px;min-height:0;padding:16px;border-radius:16px;background:var(--ft-bg);box-sizing:border-box;overflow:hidden}
.picker-heading,.picker-query,.picker-hint{flex-shrink:0}.picker-heading .section-title{flex:1;min-width:0}.picker-heading .quiet{margin-left:10px;white-space:nowrap}
.picker-query{margin:12px 0}.picker-query .field{flex:1;margin-right:10px;min-width:0}.picker-query .primary{flex-shrink:0}.picker-hint{white-space:pre-line;line-height:1.6;font-size:12px}
.picker-results{flex:1;height:0;min-height:0;margin-top:10px}.picker-group{padding:14px 2px 6px;color:var(--ft-muted);font-size:13px;font-weight:600}.picker-status{padding:14px 2px;line-height:1.6}
.picker-result{display:block;text-align:left;width:100%;padding:12px;margin:0 0 8px;border:1px solid var(--ft-border);background:var(--ft-surface);color:var(--ft-text);font-size:15px;line-height:1.5}.picker-result>text,.picker-result>uni-text{display:block}.picker-result .hint{margin-top:5px;line-height:1.5}.picker-action{background:var(--ft-soft);font-size:13px}
</style>
