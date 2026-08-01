<script setup>
import { RouterView } from 'vue-router';
import { Toaster } from 'vue-sonner';
</script>

<template>
  <RouterView />
  <!-- 토스트: 우하단 4초 (디자인시스템 §8.3), z-index 400 (§5.4) -->
  <Toaster position="bottom-right" :duration="4000" :style="{ zIndex: 400 }" />
</template>
