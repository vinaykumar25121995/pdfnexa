import type { Metadata } from 'next';
import './globals.css';
import Navbar from '@/components/Navbar';

export const metadata: Metadata = {
  title: 'PDFNexa — Next-generation PDF platform',
  description:
    'PDFNexa is the Next-generation PDF platform. Use every PDF tool, editor, converter, OCR scanner, signature verifier, and AI assistant 100% free online.',
  keywords: ['PDF Editor', 'OCR PDF', 'PDF Reader', 'PDF Converter', 'Edit PDF Online', 'PDFNexa'],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'PDFNexa',
    description: 'Next-generation PDF platform',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web, Windows, macOS, Android, iOS',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  };

  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <Navbar />
        {children}
      </body>
    </html>
  );
}
