'use client';
import { Icon } from '@astryxdesign/core/Icon';
import { NavIcon } from '@astryxdesign/core/NavIcon';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Theme } from '@astryxdesign/core/theme';
import { BellRing, ChefHat, PackageCheck, ShieldCheck, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import Image from 'next/image';
import { useEffect, useState } from 'react';
import { defaultThemeSlug, themes } from '@/astryx-themes';

const SLIDES = [
  { src: '/images/auth/curry.webp', title: 'Every order, every ingredient, every rupee — in one place.', text: 'POS, kitchen display, recipe-level inventory, purchasing, staff and finance for multi-branch restaurants.' },
  { src: '/images/auth/dining-room.webp', title: 'Run the floor in real time.', text: 'Tables, reservations and waitlists update live for every waiter, cashier and manager.' },
  { src: '/images/auth/biryani.webp', title: 'Know what every plate really costs.', text: 'Recipes deduct stock automatically, so food cost and margins are always up to date.' },
  { src: '/images/auth/fine-dining.webp', title: 'Close the day with confidence.', text: 'Bills, payments, expenses and profit & loss reconcile themselves, branch by branch.' },
];
const LIVE: [LucideIcon, string, string][] = [
  [BellRing, 'New order', 'Sent straight to the kitchen display'],
  [ChefHat, 'Order ready', 'Waiter notified to serve'],
  [PackageCheck, 'Stock updated', 'Ingredients deducted from the recipe'],
];
const SLIDE_MS = 6500;

/** Sign-in screens: a photo story of the product on the left (hidden on small screens), the form on the right. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((n) => (n + 1) % SLIDES.length), SLIDE_MS); return () => clearInterval(t); }, []);
  const s = SLIDES[i];
  const live = LIVE[i % LIVE.length];
  return (
    // astryx-exception: two-pane auth split with a full-bleed photo carousel and decorative motion; Astryx has no media/hero component.
    <div className="grid min-h-dvh lg:grid-cols-[7fr_minmax(440px,5fr)]">
      <div className="relative hidden overflow-hidden bg-[#140f0c] lg:block">
        {SLIDES.map((x, k) => (
          <div key={x.src} className="auth-slide" data-active={k === i}>
            <Image src={x.src} alt="" fill sizes="60vw" className="object-cover" priority={k === 0} />
          </div>
        ))}
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/40" />
        <Theme theme={themes[defaultThemeSlug]} mode="dark">
          <div className="absolute inset-0 flex flex-col justify-between p-10 xl:p-14">
            <div className="flex justify-start">
              <div key={`live-${i}`} className="auth-live auth-glass auth-float flex items-center gap-3 rounded-2xl px-4 py-3 shadow-2xl">
                <NavIcon icon={<Icon icon={live[0]} size="sm" />} />
                <VStack gap={0}><Text weight="semibold" size="sm">{live[1]}</Text><Text type="supporting" size="sm">{live[2]}</Text></VStack>
              </div>
            </div>
            <div className="max-w-xl">
              <div key={`copy-${i}`} className="auth-rise">
                <VStack gap={3}>
                  <Heading level={2} type="display-3">{s.title}</Heading>
                  <Text type="supporting" size="lg">{s.text}</Text>
                </VStack>
              </div>
              <div className="mt-8 flex gap-2" role="tablist" aria-label="Highlights">
                {SLIDES.map((x, k) => (
                  <button key={x.src} type="button" role="tab" aria-selected={k === i} aria-label={`Highlight ${k + 1}`} onClick={() => setI(k)}
                    className="relative h-1 w-12 cursor-pointer overflow-hidden rounded-full bg-white/25">
                    {k === i && <span key={`p-${i}`} className="auth-progress absolute inset-0 rounded-full bg-white" style={{ animationDuration: `${SLIDE_MS}ms` }} />}
                    {k < i && <span className="absolute inset-0 rounded-full bg-white/70" />}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Theme>
      </div>
      <div className="relative flex min-h-dvh flex-col overflow-hidden px-6 py-8 sm:px-10">
        <div aria-hidden className="auth-blob pointer-events-none absolute -left-24 -top-24 size-80 rounded-full bg-[oklch(0.75_0.15_55/.18)] blur-3xl" />
        <div aria-hidden className="auth-blob pointer-events-none absolute -bottom-32 -right-16 size-96 rounded-full bg-[oklch(0.65_0.16_30/.12)] blur-3xl [animation-delay:-6s]" />
        <div className="auth-rise relative">
          <HStack gap={3} align="center">
            <NavIcon icon={<Icon icon={UtensilsCrossed} size="sm" />} />
            <VStack gap={0}><Text weight="bold" size="lg">Saffron Table</Text><Text type="supporting" size="sm">Restaurant ERP</Text></VStack>
          </HStack>
        </div>
        {/* Phones and tablets: a short photo banner instead of the side panel. */}
        <div className="auth-rise relative mt-6 h-36 overflow-hidden rounded-2xl lg:hidden [animation-delay:80ms]">
          <Image src="/images/auth/curry.webp" alt="" fill sizes="100vw" className="object-cover" priority />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
          <div className="absolute bottom-3 left-4 right-4"><Theme theme={themes[defaultThemeSlug]} mode="dark"><Text weight="semibold">Every order, every ingredient, every rupee.</Text></Theme></div>
        </div>
        <div className="relative flex flex-1 items-center justify-center">
          <div className="auth-form w-full max-w-[420px] py-10">{children}</div>
        </div>
        <div className="auth-rise relative [animation-delay:600ms]">
          <HStack gap={1.5} align="center" justify="center">
            <Icon icon={ShieldCheck} size="xsm" color="secondary" />
            <Text type="supporting" size="sm">Secure sign-in · sessions are encrypted and logged</Text>
          </HStack>
        </div>
      </div>

    </div>
  );
}
