import './globals.css';
import { bootstrapScript } from '@/lib/skins';

export const metadata = {
  title: 'BeaconAmp',
  description: 'A Winamp-style player for internet radio and your own files, with live visualizers and skins.',
};

// The skin bootstrap writes tokens + data-skin onto <html> before hydration so a reload lands on
// the stored skin with no flash. suppressHydrationWarning covers the attributes that script adds.
export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootstrapScript() }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
