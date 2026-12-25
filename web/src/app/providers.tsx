'use client';
import { LinkProvider } from '@astryxdesign/core/Link';
import { Theme } from '@astryxdesign/core/theme';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Link from 'next/link';
import { ThemeProvider, useTheme } from 'next-themes';
import { useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import { defaultThemeSlug, themes } from '@/astryx-themes';
import { ConfirmHost } from '@/components/common/confirm';
import { ApiError } from '@/lib/api';
import { ToastBridge } from '@/lib/toast';
import { makeStore } from '@/store';
import { Provider as ReduxProvider } from 'react-redux';

/** Astryx theme root: follows the light/dark choice made through next-themes. */
function AstryxRoot({ children }: { children: React.ReactNode }) {
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const mode = mounted ? (resolvedTheme === 'dark' ? 'dark' : 'light') : 'system';
  return (
    <Theme theme={themes[defaultThemeSlug]} mode={mode}>
      <LinkProvider component={Link}>{children}</LinkProvider>
    </Theme>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [store] = useState(makeStore);
  const [qc] = useState(() => new QueryClient({
    defaultOptions: {
      queries: { staleTime: 20_000, refetchOnWindowFocus: false, retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2 },
    },
  }));
  return (
    <ReduxProvider store={store}>
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      <AstryxRoot>
        <QueryClientProvider client={qc}>
          {children}
          <ConfirmHost />
          <ToastBridge />
          <Toaster position="top-right" richColors closeButton />
        </QueryClientProvider>
      </AstryxRoot>
    </ThemeProvider>
    </ReduxProvider>
  );
}
