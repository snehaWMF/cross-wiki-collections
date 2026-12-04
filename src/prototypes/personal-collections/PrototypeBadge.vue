<script setup lang="ts">
/**
 * Small "Prototype" tag pinned bottom-right. Opens a panel with the prototype's
 * setting: which wikis' content the Saved page shows.
 */
import { onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CdxButton, CdxIcon, CdxRadio } from '@wikimedia/codex'
import { cdxIconClose, cdxIconLabFlask } from '@wikimedia/codex-icons'

import { SAVED_PATH, useCollections, type ContentMix } from './useCollections'

const { ui, itemsIn } = useCollections()
const route = useRoute()
const router = useRouter()

/**
 * If the setting leaves the open collection empty (e.g. きのこ under "Only
 * this wiki"), go back out to the Collections tab.
 */
watch(
  () => ui.contentMix,
  () => {
    const id = route.query.collection
    if (typeof id === 'string' && id && itemsIn(id).length === 0) {
      router.push({ path: SAVED_PATH, query: { view: 'collections' } })
    }
  },
)

const CONTENT_OPTIONS: { value: ContentMix; label: string }[] = [
  { value: 'local', label: 'Only this wiki' },
  { value: 'languages', label: 'With other languages' },
  { value: 'projects', label: 'With all wiki projects' },
]

const open = ref(false)
const rootRef = ref<HTMLElement | null>(null)

function onDocPointerDown(event: PointerEvent) {
  if (!rootRef.value?.contains(event.target as Node)) open.value = false
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') open.value = false
}

watch(open, (isOpen) => {
  if (isOpen) {
    document.addEventListener('pointerdown', onDocPointerDown)
    document.addEventListener('keydown', onKeydown)
  } else {
    document.removeEventListener('pointerdown', onDocPointerDown)
    document.removeEventListener('keydown', onKeydown)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown)
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div ref="rootRef" class="pc-proto">
    <div v-if="open" class="pc-proto__panel" role="dialog" aria-label="Settings">
      <CdxButton
        class="pc-proto__close"
        weight="quiet"
        size="small"
        aria-label="Close"
        @click="open = false"
      >
        <CdxIcon :icon="cdxIconClose" size="small" />
      </CdxButton>

      <fieldset class="pc-proto__content">
        <legend class="pc-proto__legend">Saved content</legend>
        <CdxRadio
          v-for="option in CONTENT_OPTIONS"
          :key="option.value"
          v-model="ui.contentMix"
          name="pc-proto-content"
          :input-value="option.value"
        >
          {{ option.label }}
        </CdxRadio>
      </fieldset>
    </div>

    <button
      type="button"
      class="pc-proto__badge"
      :aria-expanded="open"
      aria-haspopup="dialog"
      @click="open = !open"
    >
      <CdxIcon :icon="cdxIconLabFlask" size="small" />
      Prototype
    </button>
  </div>
</template>

<style scoped>
.pc-proto {
  position: fixed;
  bottom: var(--spacing-100, 16px);
  right: var(--spacing-100, 16px);
  z-index: 45;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--spacing-50, 8px);
}

.pc-proto__badge {
  display: inline-flex;
  align-items: center;
  gap: var(--spacing-25, 4px);
  padding: var(--spacing-25, 4px) var(--spacing-75, 12px);
  /* Codex "warning" palette: pale yellow reads as draft / not the real thing. */
  border: 1px solid var(--border-color-warning, #ab7f2a);
  border-radius: 999px;
  background-color: var(--background-color-warning-subtle, #fef6e7);
  box-shadow: var(--box-shadow-small, 0 1px 2px rgba(0, 0, 0, 0.1));
  color: var(--color-base, #202122);
  font: inherit;
  font-size: var(--font-size-x-small, 12px);
  font-weight: var(--font-weight-bold, 700);
  line-height: var(--line-height-x-small, 1.5);
  cursor: pointer;
}

.pc-proto__badge:hover {
  background-color: var(--background-color-warning-subtle--hover, #fdf2d5);
}

.pc-proto__badge :deep(.cdx-icon) {
  color: currentColor;
}

.pc-proto__panel {
  box-sizing: border-box;
  width: 340px;
  max-width: calc(100vw - 32px);
  padding: var(--spacing-75, 12px) var(--spacing-100, 16px) var(--spacing-100, 16px);
  border: 1px solid var(--border-color-base, #a2a9b1);
  border-radius: var(--border-radius-base, 2px);
  background-color: var(--background-color-base, #fff);
  box-shadow: var(--box-shadow-medium, 0 2px 8px rgba(0, 0, 0, 0.15));
  color: var(--color-base, #202122);
  font-size: var(--font-size-small, 14px);
  line-height: var(--line-height-small, 1.571);
}

.pc-proto__panel {
  position: relative;
}

/* Top-right, level with the first field's label. */
.pc-proto__close {
  position: absolute;
  top: var(--spacing-50, 8px);
  right: var(--spacing-50, 8px);
}

/* No border or indent; the close button sits beside the legend. */
.pc-proto__content {
  margin: 0;
  padding: 0;
  border: 0;
}

.pc-proto__legend {
  float: left;
  width: 100%;
  margin-bottom: var(--spacing-50, 8px);
  padding: 0;
  font-weight: var(--font-weight-bold, 700);
}

.pc-proto__content :deep(.cdx-radio) {
  clear: both;
}
</style>
