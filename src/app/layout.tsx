import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ToastProvider } from '@/components/ui/toast';
import { getAppConfig, getCompanyInfo } from '@/lib/app-config-server';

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
    <html lang="en">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
