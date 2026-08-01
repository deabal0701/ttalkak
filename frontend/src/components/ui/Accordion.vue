<script setup>
// FAQ 등 단순 아코디언 (Reka UI) — items: [{ q, a }]
import { AccordionRoot, AccordionItem, AccordionHeader, AccordionTrigger, AccordionContent } from 'reka-ui';

defineProps({
  items: { type: Array, required: true },
});
</script>

<template>
  <AccordionRoot type="single" collapsible class="divide-y divide-border rounded-lg border border-border">
    <AccordionItem
      v-for="(item, i) in items"
      :key="i"
      :value="`item-${i}`"
    >
      <AccordionHeader>
        <AccordionTrigger
          class="group flex w-full items-center justify-between px-5 py-4 text-left text-base font-medium text-foreground outline-none transition-colors duration-fast hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          {{ item.q }}
          <svg
            class="size-4 shrink-0 text-muted-foreground transition-transform duration-base group-data-[state=open]:rotate-180"
            viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </AccordionTrigger>
      </AccordionHeader>
      <AccordionContent class="px-5 pb-4 text-base text-muted-foreground">
        {{ item.a }}
      </AccordionContent>
    </AccordionItem>
  </AccordionRoot>
</template>
