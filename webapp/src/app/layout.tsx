import type { Metadata } from 'next';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from '@/contexts/AuthContext';
import './globals.css';

export const metadata: Metadata = {
  title: 'SecureChat — End-to-End Encrypted Messaging',
  description: 'A real-time, secure messaging app built with Next.js and Firebase.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Outfit:wght@700;800&display=swap" rel="stylesheet" />
      </head>
      <body>
        <div className="animated-bg">
          <div className="blob blob-1" />
          <div className="blob blob-2" />
          <div className="blob blob-3" />
        </div>
        <AuthProvider>
          {children}
          <Toaster position="top-center" toastOptions={{
            style: { background: '#1E2C3A', color: '#fff', border: '1px solid #2B5278' },
          }} />
        </AuthProvider>
      </body>
    </html>
  );
}
