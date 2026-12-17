import { Suspense } from 'react';
import WebWorkspaceClient from '@/components/WebWorkspaceClient';

export default function WorkspacePage() {
  return (
    <Suspense fallback={<div className="p-10 text-center text-sm font-bold text-slate-500">Loading PDFsphere Studio...</div>}>
      <WebWorkspaceClient />
    </Suspense>
  );
}
