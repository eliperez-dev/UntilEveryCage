<script lang="ts">
  import { getContext } from 'svelte';
  import { writable } from 'svelte/store';
  import { language, tr } from '../app/language';
  import { MAP_STATUS_CONTEXT, TASK_LABELS, type MapStatus, type MapTask } from './status';
  import { DEFAULT_PROGRESS_SETTINGS, type ProgressPatch } from './progressAnimation';
  const tracker = getContext<MapStatus | undefined>(MAP_STATUS_CONTEXT);
  const settings = tracker?.animationSettings ?? writable(DEFAULT_PROGRESS_SETTINGS);
  let selected = $state<MapTask>('results');
  const tasks = Object.keys(DEFAULT_PROGRESS_SETTINGS.expectedMs) as MapTask[];
  function update(patch: ProgressPatch) { tracker?.configureAnimation(patch); }
</script>

<details class="progress-controls">
  <summary>{tr('Loading animation', $language)}</summary>
  <fieldset>
    <label class="checkbox"><input type="checkbox" checked={$settings.enabled} onchange={e => update({enabled:e.currentTarget.checked})} />{tr('Animate percentages', $language)}</label>
    <label for="debug-progress-tick">{tr('Percent tick rate', $language)}<output>{$settings.tickHz} Hz</output></label>
    <input id="debug-progress-tick" type="range" min="25" max="1000" step="25" value={$settings.tickHz} oninput={e => update({tickHz:e.currentTarget.valueAsNumber})} />
    <label for="debug-progress-fps">{tr('Display refresh', $language)}<output>{$settings.renderHz} Hz</output></label>
    <input id="debug-progress-fps" type="range" min="10" max="60" step="5" value={$settings.renderHz} oninput={e => update({renderHz:e.currentTarget.valueAsNumber})} />
    <label for="debug-progress-hold">{tr('Completion hold', $language)}<output>{$settings.holdMs} ms</output></label>
    <input id="debug-progress-hold" type="range" min="0" max="500" step="10" value={$settings.holdMs} oninput={e => update({holdMs:e.currentTarget.valueAsNumber})} />
    <label for="debug-progress-ceiling">{tr('Estimated ceiling', $language)}<output>{$settings.ceiling}%</output></label>
    <input id="debug-progress-ceiling" type="range" min="50" max="99" step="1" value={$settings.ceiling} oninput={e => update({ceiling:e.currentTarget.valueAsNumber})} />
    <label for="debug-progress-margin">{tr('Conservative margin', $language)}<output>{$settings.marginPercent}%</output></label>
    <input id="debug-progress-margin" type="range" min="0" max="100" step="1" value={$settings.marginPercent} oninput={e => update({marginPercent:e.currentTarget.valueAsNumber})} />
    <label for="debug-progress-stage">{tr('Loading stage', $language)}</label>
    <select id="debug-progress-stage" bind:value={selected}>{#each tasks as task}<option value={task}>{tr(TASK_LABELS[task], $language).replace(/\*\*/g, '')}</option>{/each}</select>
    <label for="debug-progress-duration">{tr('Expected duration', $language)}<output>{$settings.expectedMs[selected]} ms</output></label>
    <input id="debug-progress-duration" type="range" min="50" max="30000" step="50" value={$settings.expectedMs[selected]} oninput={e => update({expectedMs:{[selected]:e.currentTarget.valueAsNumber}})} />
    <small>{tr('With margin: {duration} ms', $language).replace('{duration}', String(Math.round($settings.expectedMs[selected] * (1 + $settings.marginPercent / 100))))}</small>
    <small>{tr('Measured defaults; temporary overrides.', $language)}</small>
    <button type="button" onclick={() => tracker?.resetAnimation()}>{tr('Reset loading animation', $language)}</button>
  </fieldset>
</details>

<style>
  details{border-top:1px solid var(--line,#444);margin-top:.75rem;}summary{cursor:pointer;min-height:44px;align-content:center;font-weight:600;}
  fieldset{min-inline-size:0;border:0;margin:.3rem 0 .8rem;padding:0;display:grid;gap:.1rem;}label{display:flex;justify-content:space-between;align-items:center;gap:.5rem;min-height:32px;}
  input[type=range]{width:100%;min-height:44px;accent-color:var(--ink,#eee);}select,button{background:var(--panel,#181818);color:inherit;border:1px solid var(--line,#565656);border-radius:.45rem;min-height:44px;padding:.35rem;font:inherit;}
  .checkbox{justify-content:flex-start;min-height:44px;}.checkbox input{width:18px;height:18px;accent-color:var(--ink,#eee);}small,output{opacity:.75;}button{cursor:pointer;margin-top:.4rem;}
  button:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid currentColor;outline-offset:3px;}
</style>
