import { Suspense } from 'react';
import DashboardClient from '@/components/DashboardClient';

export default function DashboardPage() {
  return (
    <Suspense fallback={<div className="p-10 text-center text-sm font-bold text-slate-500">Loading PDFsphere Account & Library...</div>}>
      <DashboardClient />
    </Suspense>
  );
}
