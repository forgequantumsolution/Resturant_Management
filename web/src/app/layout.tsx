import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { Providers } from './providers';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });

export const metadata: Metadata = { title: { default: 'Saffron Table · RMS', template: '%s · RMS' }, description: 'Restaurant management system' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-astryx-theme="saffron" suppressHydrationWarning>
      <body className={inter.variable}><Providers>{children}</Providers></body>
    </html>
  );
}
