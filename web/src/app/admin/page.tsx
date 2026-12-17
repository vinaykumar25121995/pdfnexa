import { Suspense } from 'react';
import AdminAppClient from '@/components/AdminAppClient';

export default function AdminPage() {
  return (
    <Suspense fallback={<div className="p-10 text-center text-sm font-bold text-slate-500">Loading PDFsphere Admin App...</div>}>
      <AdminAppClient />
    </Suspense>
  );
}
