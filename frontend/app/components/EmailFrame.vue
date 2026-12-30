<script setup lang="ts">
/**
 * Renders untrusted email HTML in a sandboxed iframe: no scripts, no forms, no top navigation.
 * `allow-same-origin` (without `allow-scripts`) only lets us measure the content height.
 */
/** Upper bound for the frame height; anything longer scrolls inside the frame. */
const MAX_HEIGHT = 20_000

const props = defineProps<{ html: string; allowRemote: boolean; title: string }>()

const apiBase = String(useRuntimeConfig().public.apiBase || '')
const apiOrigin = (() => {
  try {
    return apiBase ? new URL(apiBase).origin : ''
  } catch {
    return ''
  }
})()

const srcdoc = computed(() => {
  const remote = props.allowRemote ? ' https: http:' : ''
  const csp = [
    "default-src 'none'",
    `img-src 'self' data: blob: ${apiOrigin}${remote}`,
    `style-src 'unsafe-inline'${remote}`,
    `font-src data:${remote}`,
    `media-src 'self' data:${remote}`,
  ].join('; ')

  return `<!doctype html>
<html><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="no-referrer">
<base target="_blank">
<style>
  html, body { margin: 0; background: #fff; color: #1f2937; }
  body { font: 15px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; overflow-wrap: anywhere; }
  img { max-width: 100%; height: auto; }
  table { max-width: 100%; }
  a { color: #4f46e5; }
  /* The frame is sized to its content, so a body sized to the frame would grow forever. */
  html:root, html:root body { height: auto !important; min-height: 0 !important; }
</style>
</head><body>${props.html}</body></html>`
})

const iframe = ref<HTMLIFrameElement | null>(null)
const height = ref(200)
let observer: ResizeObserver | null = null

function measure() {
  const doc = iframe.value?.contentDocument
  if (doc?.documentElement) height.value = Math.min(MAX_HEIGHT, Math.max(120, doc.documentElement.scrollHeight))
}

function onLoad() {
  observer?.disconnect()
  const doc = iframe.value?.contentDocument
  if (!doc?.body) return
  measure()
  observer = new ResizeObserver(measure)
  observer.observe(doc.body)
  // Late-loading images change the height without resizing <body> in some browsers.
  doc.querySelectorAll('img').forEach((img) => img.addEventListener('load', measure, { once: true }))
}

onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <iframe
    ref="iframe"
    :title="title"
    :srcdoc="srcdoc"
    sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
    referrerpolicy="no-referrer"
    :style="{ height: `${height}px` }"
    class="box-content block w-[calc(100%-40px)] rounded-xl border-0 bg-white p-5"
    @load="onLoad"
  />
</template>
