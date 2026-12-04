<script setup lang="ts">
definePage({
  meta: {
    title: 'Personal collections (old address)',
    platform: 'web',
    hidden: true,
  },
})

/**
 * Old address → `/saved`, the prototype's starting page. A full-page
 * `location.replace` (not a router push) so the new page load applies its
 * usual starting-point rule (bare URL resets to the sample collections).
 */
import { useRouter } from 'vue-router'

import { SAVED_PATH } from './useCollections'

const router = useRouter()

window.location.replace(router.resolve({ path: SAVED_PATH }).href)
</script>

<template>
  <span />
</template>
