<template><view class="tv-search">
  <view class="tv-query" :class="{'tv-query-editing':systemInput}">
    <input class="tv-query-input" :value="modelValue" :adjust-position="false" placeholder="输入片名、首字母或拼音" confirm-type="search" @input="systemUpdate" @confirm="confirm" @focus="startSystemInput" @blur="endSystemInput" @keyboardheightchange="keyboardChanged"/>
  </view>
  <view class="tv-search-columns">
    <view class="tv-keyboard">
      <view class="tv-keys">
        <button v-for="letter in letters" :key="letter" :data-tv-id="'key-'+letter" :data-tv-default="letter==='A'" @click="append(letter)">{{letter}}</button>
      </view>
      <view class="tv-key-actions">
        <button @click="change(modelValue.slice(0,-1))">删除</button>
        <button @click="change('')">清空</button>
        <button data-tv-id="system-input">中文输入</button>
        <button class="tv-submit" data-tv-id="submit-search" @click="submit">搜索</button>
      </view>
      <text class="tv-search-example hint">例如 kb / kuangb → 狂飙</text>
    </view>
    <view class="tv-suggestions">
      <view v-if="recentTitles.length" class="tv-history">
        <text class="tv-search-heading">最近搜索</text>
        <view class="tv-history-keys">
          <button v-for="title in recentTitles" :key="title" :data-tv-id="'history-'+title" @click="choose(title)">{{title}}</button>
        </view>
      </view>
      <text class="tv-search-heading">{{modelValue?'片名联想':'近期热门'}}</text>
      <view v-if="suggestions.length" class="tv-suggestion-list">
        <button v-for="row in suggestions" :key="row.id" :data-tv-id="'suggest-'+row.id" class="tv-suggestion" @click="choose(row.title)">
          <text class="tv-suggestion-title">{{row.title}}</text><text class="tv-suggestion-type">{{row.type==='movie'?'电影':'剧集'}}</text>
        </button>
      </view>
      <text v-else class="hint">{{titleSyncState.busy?'正在同步热门片名…':modelValue?'暂无线索，可输入中文直接搜索':'热门片名稍后自动更新'}}</text>
    </view>
  </view>
</view></template>
<script setup lang="ts">
import {computed,ref} from 'vue'
import {hotTitles,titleSyncState,titleSearchHistory} from '@/services/title-index'
const props=defineProps<{modelValue:string}>(),emit=defineEmits<{'update:modelValue':[value:string];search:[];'blur-query':[]}>()
const letters='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split(''),systemInput=ref(false),history=titleSearchHistory()
let keyboardShown=false, keyboardClosedAt=0
const recentTitles=computed(()=>props.modelValue?[]:history.slice(0,3))
const suggestions=computed(()=>{
  void titleSyncState.count
  void titleSyncState.completed
  const rows=hotTitles.suggestions(props.modelValue)
  return recentTitles.value.length?rows.slice(0,5):rows
})
function change(value:string){emit('update:modelValue',value)}function append(value:string){change(props.modelValue+value.toLowerCase())}
function choose(title:string){change(title);submit()}
function startSystemInput(){
  keyboardShown=false
  keyboardClosedAt=0
  systemInput.value=true
}
function endSystemInput(){systemInput.value=false}
function closeSystemInput(){
  if(!systemInput.value)return
  endSystemInput()
  emit('blur-query')
  uni.hideKeyboard()
}
function keyboardChanged(event:{detail:{height:number}}){
  if(!systemInput.value)return
  if(event.detail.height>0)keyboardShown=true
  else if(keyboardShown){keyboardClosedAt=Date.now();endSystemInput();emit('blur-query')}
}
function systemUpdate(event:Event){change((event as CustomEvent<{value:string}>).detail.value)}
function confirm(event:{detail:{value:string}}){change(event.detail.value);submit()}
function submit(){closeSystemInput();emit('search')}
function handleBack(){
  if(systemInput.value){closeSystemInput();return true}
  // Android can deliver the page back event just after reporting a hidden IME.
  if(keyboardClosedAt&&Date.now()-keyboardClosedAt<500){keyboardClosedAt=0;return true}
  return false
}
defineExpose({handleBack})
</script>
<style scoped>
.tv-query {
  display: flex;
  align-items: center;
  min-height: calc(52 * var(--tv-unit));
  margin-bottom: calc(18 * var(--tv-unit));
  padding: 0 calc(16 * var(--tv-unit));
  background: var(--ft-surface);
  border: 1px solid var(--ft-border);
  border-radius: calc(8 * var(--tv-unit));
}
.tv-search-columns {
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 1fr);
  column-gap: calc(32 * var(--tv-unit));
  align-items: start;
}
.tv-keys,.tv-key-actions,.tv-history-keys,.tv-suggestion-list {
  display: grid;
  gap: calc(10 * var(--tv-unit));
}
.tv-keys { grid-template-columns: repeat(6,minmax(0,1fr)); }
.tv-key-actions {
  grid-template-columns: repeat(4,minmax(0,1fr));
  margin-top: calc(14 * var(--tv-unit));
}
.tv-history-keys { grid-template-columns: repeat(3,minmax(0,1fr)); }
.tv-search button {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0 calc(8 * var(--tv-unit));
  line-height: 1.2;
  white-space: nowrap;
  background: var(--ft-soft);
}
.tv-search .tv-keys button {
  height: calc(36 * var(--tv-unit));
  min-height: 0;
  line-height: calc(36 * var(--tv-unit));
  font-size: calc(19 * var(--tv-unit));
}
.tv-search .tv-key-actions button,.tv-search .tv-history-keys button {
  height: calc(38 * var(--tv-unit));
  min-height: 0;
  line-height: calc(38 * var(--tv-unit));
  font-size: calc(16 * var(--tv-unit));
}
.tv-search .tv-submit { background: #237da8; color: white; }
.tv-search-example { display: block; margin-top: calc(10 * var(--tv-unit)); }
.tv-search-heading {
  display: block;
  margin-bottom: calc(8 * var(--tv-unit));
  font-size: calc(19 * var(--tv-unit));
  font-weight: 700;
  line-height: 1.25;
}
.tv-history { margin-bottom: calc(14 * var(--tv-unit)); }
.tv-suggestion-list { gap: calc(7 * var(--tv-unit)); }
.tv-search .tv-suggestion {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: calc(34 * var(--tv-unit));
  min-height: 0;
  padding: 0 calc(12 * var(--tv-unit));
  background: var(--ft-surface);
  font-size: calc(17 * var(--tv-unit));
  text-align: left;
}
.tv-history-keys button,.tv-suggestion-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tv-suggestion-title { min-width: 0; }
.tv-suggestion-type {
  flex-shrink: 0;
  margin-left: calc(10 * var(--tv-unit));
  font-size: calc(13 * var(--tv-unit));
  color: var(--ft-muted);
}
</style>
<style>
.tv-screen.tv-screen .tv-query .tv-query-input{flex:1;min-width:0;height:calc(42 * var(--tv-unit));font-size:calc(21 * var(--tv-unit));background:transparent}
.tv-screen.tv-screen .tv-query input{color:inherit;opacity:1;-webkit-text-fill-color:currentColor;outline:none!important;box-shadow:none;transform:none;background:transparent!important}
.tv-screen.tv-screen .tv-query-editing{border-color:var(--ft-accent);box-shadow:inset 0 0 0 1px var(--ft-accent)}
</style>
