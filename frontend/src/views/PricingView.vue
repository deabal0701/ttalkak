<script setup>
// 요금제 — 본 구현(결제 연결·월/연 토글)은 S13 (§12.5). 현재는 소개용.
import MarketingShell from '@/components/shell/MarketingShell.vue';
import Card from '@/components/ui/Card.vue';
import Badge from '@/components/ui/Badge.vue';
import Button from '@/components/ui/Button.vue';
import { RouterLink } from 'vue-router';
</script>

<template>
  <MarketingShell>
    <div class="mx-auto max-w-[880px] px-6 py-20">
      <h1 class="text-center text-3xl font-bold text-foreground">요금제</h1>
      <p class="mt-3 text-center text-base text-muted-foreground">
        무료로 시작하고, 필요할 때 업그레이드하세요.
      </p>
      <div class="mt-12 grid gap-5 md:grid-cols-2">
        <Card class="p-8">
          <h2 class="text-xl font-semibold text-foreground">Free</h2>
          <p class="mt-3 text-4xl font-bold text-foreground tabular-nums">0원</p>
          <ul class="mt-6 space-y-3 text-sm text-muted-foreground">
            <li>✓ 가입 시 120크레딧 (덱 약 3개)</li>
            <li>✓ 전 템플릿 미리보기</li>
            <li>✓ PDF 내보내기 (워터마크)</li>
            <li>✓ 문서 3개 저장</li>
          </ul>
          <RouterLink to="/auth" class="mt-8 block">
            <Button variant="secondary" class="w-full">무료로 시작</Button>
          </RouterLink>
        </Card>
        <Card class="border-2 border-primary p-8">
          <div class="flex items-center justify-between">
            <h2 class="text-xl font-semibold text-foreground">Pro</h2>
            <Badge variant="accent">가장 인기</Badge>
          </div>
          <p class="mt-3 text-4xl font-bold text-foreground tabular-nums">
            월 14,900원
          </p>
          <p class="mt-1 text-sm text-muted-foreground">연간 결제 시 월 11,900원 (2개월 무료)</p>
          <ul class="mt-6 space-y-3 text-sm text-muted-foreground">
            <li>✓ 매월 1,200크레딧 (덱 약 30개)</li>
            <li>✓ PPTX 내보내기 · 워터마크 제거</li>
            <li>✓ 전체 템플릿 · 문서 무제한</li>
            <li>✓ 문서 업로드 변환 (PDF/DOCX)</li>
          </ul>
          <Button class="mt-8 w-full" disabled>결제 오픈 준비 중</Button>
        </Card>
      </div>
      <p class="mt-8 text-center text-xs text-muted-foreground">
        결제는 토스페이먼츠로 안전하게 처리되며, 결제 후 7일 이내 크레딧 미사용 시 전액 환불됩니다.
      </p>
    </div>
  </MarketingShell>
</template>
