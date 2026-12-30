<script setup lang="ts">
import { Toaster } from 'vue-sonner'
import 'vue-sonner/style.css'

// Social networks only accept absolute image URLs, and the site URL is known at runtime.
const siteUrl = String(useRuntimeConfig().public.siteUrl).replace(/\/+$/, '')
useSeoMeta({ ogImage: `${siteUrl}/og-image.png` })

useHead({ titleTemplate: (title) => (title && !title.startsWith('Temp Mail') ? `${title} · Temp Mail` : title || '') })
</script>

<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <Toaster theme="dark" position="bottom-right" rich-colors />
</template>
