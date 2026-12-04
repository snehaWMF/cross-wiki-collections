<script setup lang="ts">
definePage({
  meta: {
    title: 'Article',
    platform: 'web',
    // Opened from Saved page cards; the prototype starts on the Saved page.
    hidden: true,
  },
})

/**
 * Plain reading view for items opened from the Saved page. No saving here:
 * this prototype is about how the Saved page shows collections.
 */
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CdxIcon } from '@wikimedia/codex'
import { cdxIconStar } from '@wikimedia/codex-icons'

import ArticleLive from '@/components/article/ArticleLive.vue'
import SavedChrome from '../personal-collections/SavedChrome.vue'
import {
  ARTICLE_PATH,
  normalizeTitle,
  useCollections,
} from '../personal-collections/useCollections'

const route = useRoute()
const router = useRouter()
const { startArticle } = useCollections()

const article = computed(() => normalizeTitle(String(route.query.title || startArticle.value)))

watch(article, () => window.scrollTo(0, 0))

/** Non-article namespaces — these open on Wikipedia instead of in the prototype. */
const NAMESPACE =
  /^(file|image|media|special|help|wikipedia|wp|template|category|portal|talk|user|draft|module|mediawiki|timedtext|book|wikt|wiktionary|commons|[a-z ]+ talk):/i

/**
 * Article bodies link with Parsoid-relative hrefs (`./Title`). Keep readers
 * inside the prototype: wiki links open here, same-page anchors scroll, and
 * everything else (files, help pages…) opens on Wikipedia in a new tab.
 */
function onArticleClick(event: MouseEvent) {
  const anchor = (event.target as HTMLElement).closest('a')
  const href = anchor?.getAttribute('href')
  if (!anchor || !href?.startsWith('./')) return
  event.preventDefault()

  const [path, fragment] = href.slice(2).split('#')
  const title = normalizeTitle(decodeURIComponent(path.split('?')[0]))

  if (fragment && title === article.value) {
    document.getElementById(decodeURIComponent(fragment))?.scrollIntoView()
    return
  }
  if (NAMESPACE.test(title) || !anchor.getAttribute('rel')?.includes('mw:WikiLink')) {
    window.open(`https://en.wikipedia.org/wiki/${href.slice(2)}`, '_blank', 'noopener')
    return
  }

  const to = { path: ARTICLE_PATH, query: { title } }
  if (event.metaKey || event.ctrlKey || event.shiftKey) {
    window.open(router.resolve(to).href, '_blank')
  } else {
    void router.push(to)
  }
}
</script>

<template>
  <SavedChrome>
    <div class="pc-article" @click="onArticleClick">
      <ArticleLive :article="article">
        <template #header-actions>
          <a href="#" class="pc-action pc-action--active" aria-current="true" @click.prevent
            >Read</a
          >
          <a href="#" class="pc-action" @click.prevent>Edit</a>
          <a href="#" class="pc-action" @click.prevent>Edit source</a>
          <a href="#" class="pc-action" @click.prevent>View history</a>
          <a href="#" class="pc-action pc-action--watch" @click.prevent>
            <CdxIcon :icon="cdxIconStar" size="x-small" />Watch
          </a>
        </template>
      </ArticleLive>
    </div>
  </SavedChrome>
</template>

<style scoped>
/* Mirrors ArticleHeader's own action styles (slot content isn't covered by its scoped CSS). */
.pc-action {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin: 0 0 -1px;
  padding: var(--spacing-50, 8px) 1px;
  border-bottom: 2px solid transparent;
  color: var(--color-progressive, #36c);
  text-decoration: none;
}

.pc-action:hover {
  text-decoration: underline;
}

.pc-action--active {
  border-bottom-color: var(--color-base, #202122);
  color: var(--color-base, #202122);
  font-weight: var(--font-weight-bold, 700);
}

.pc-action--active:hover {
  text-decoration: none;
}

.pc-action--watch :deep(.cdx-icon) {
  color: var(--color-progressive, #36c);
}
</style>
