<template>
  <!-- S03에서 디자인시스템 §12.1 사양으로 구현한다. S00은 토큰 적용 확인용 플레이스홀더. -->
  <main class="flex min-h-screen flex-col items-center justify-center gap-4 bg-background">
    <h1 class="text-3xl font-bold text-foreground">딸깍 슬라이드</h1>
    <p class="text-muted-foreground">어떤 발표를 준비하시나요?</p>
    <button
      type="button"
      class="rounded-md bg-primary px-4 py-2 text-primary-foreground transition-colors duration-fast hover:bg-primary-hover"
    >
      만들기
    </button>
  </main>
</template>
