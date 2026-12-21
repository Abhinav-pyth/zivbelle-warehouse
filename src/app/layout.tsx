import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ToastProvider } from '@/components/ui/toast';
import { ThemeProvider } from '@/components/theme-provider';
import { getAppConfig, getCompanyInfo } from '@/lib/app-config-server';
import { DEFAULT_THEME, THEME_KEYS, THEME_STORAGE_KEY } from '@/lib/themes';

const themeScript = `(function(){try{var keys=${JSON.stringify(THEME_KEYS)};var t=window.localStorage.getItem('${THEME_STORAGE_KEY}');document.documentElement.dataset.theme=keys.indexOf(t)>-1?t:'${DEFAULT_THEME}';}catch(e){}})();`;

export async function generateMetadata(): Promise<Metadata> {
  let appName = 'Zivbelle Inventory Manager';
  let companyName = 'ZIVBELLE LIFESTYLE PRIVATE LIMITED';
  try {
    const [config, company] = await Promise.all([getAppConfig(), getCompanyInfo()]);
    appName = config.appName;
    companyName = company.name;
  } catch {
    // Defaults above are used if configuration cannot be read.
  }
  return {
    title: {
      default: appName,
      template: `%s | ${appName}`,
    },
    description: `Barcode, warehouse, order, accounts and document management for ${companyName}.`,
    manifest: '/manifest.webmanifest',
    robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0a0a0a',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script dangerouslySetInnerHTML={{ __html: "if('serviceWorker' in navigator){window.addEventListener('load',()=>{navigator.serviceWorker.register('/sw.js').catch(()=>{});});}" }} />
      </head>
      <body>
        <ThemeProvider>
          <ToastProvider>{children}</ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
