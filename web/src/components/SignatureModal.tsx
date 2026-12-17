'use client';

import { useEffect, useRef, useState } from 'react';
import { PenTool, Upload, X } from 'lucide-react';

interface SignatureModalProps {
  open: boolean;
  onClose: () => void;
  onApplySignature: (dataUrl: string, signerName: string) => void;
}

export default function SignatureModal({ open, onClose, onApplySignature }: SignatureModalProps) {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [signerName, setSignerName] = useState('Vinay Kumar');
  const [typedText, setTypedText] = useState('Vinay Kumar');
  const [uploadUrl, setUploadUrl] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    if (!open || tab !== 'draw') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }
  }, [open, tab]);

  if (!open) return null;

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    drawingRef.current = true;
    const ctx = canvasRef.current?.getContext('2d');
    const { x, y } = getCoords(e);
    ctx?.beginPath();
    ctx?.moveTo(x, y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    const { x, y } = getCoords(e);
    ctx?.lineTo(x, y);
    ctx?.stroke();
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const clearPad = () => {
    const c = canvasRef.current;
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
  };

  const apply = () => {
    if (tab === 'draw' && canvasRef.current) {
      onApplySignature(canvasRef.current.toDataURL('image/png'), signerName);
      onClose();
      return;
    }
    if (tab === 'type') {
      const c = document.createElement('canvas');
      c.width = 420;
      c.height = 120;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.font = 'italic 44px Georgia, serif';
        ctx.fillStyle = '#0f172a';
        ctx.textBaseline = 'middle';
        ctx.fillText(typedText || signerName || 'Signed', 16, 60);
      }
      onApplySignature(c.toDataURL('image/png'), signerName || typedText);
      onClose();
      return;
    }
    if (tab === 'upload' && uploadUrl) {
      onApplySignature(uploadUrl, signerName);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900">
            <PenTool className="w-4 h-4 text-indigo-600" />
            <span>Add Digital E-Signature</span>
          </div>
          <button onClick={onClose} className="p-1 text-slate-500 hover:bg-slate-100 rounded cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Signer Name (stamped with UTC timestamp)</label>
            <input
              type="text"
              value={signerName}
              onChange={(e) => setSignerName(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          <div className="flex border border-slate-200 rounded-lg overflow-hidden text-xs font-bold">
            {(['draw', 'type', 'upload'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`flex-1 py-2 capitalize cursor-pointer ${
                  tab === t ? 'bg-indigo-600 text-white' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {tab === 'draw' && (
            <div className="space-y-2">
              <canvas
                ref={canvasRef}
                width={380}
                height={140}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className="w-full h-36 border-2 border-dashed border-slate-300 rounded-xl bg-slate-50 touch-none cursor-crosshair"
              />
              <button onClick={clearPad} className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer">
                Clear Signature Pad
              </button>
            </div>
          )}

          {tab === 'type' && (
            <div className="space-y-2">
              <input
                type="text"
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                placeholder="Type your signature..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <div className="h-24 border border-slate-200 rounded-xl flex items-center justify-center bg-slate-50 font-serif italic text-3xl text-slate-900">
                {typedText || 'Preview'}
              </div>
            </div>
          )}

          {tab === 'upload' && (
            <label className="border-2 border-dashed border-slate-300 rounded-xl p-6 flex flex-col items-center gap-2 cursor-pointer hover:bg-slate-50">
              <Upload className="w-6 h-6 text-indigo-600" />
              <span className="text-xs font-semibold text-slate-700">Choose PNG / JPG Signature Image</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => setUploadUrl(String(reader.result || ''));
                  reader.readAsDataURL(file);
                }}
              />
              {uploadUrl && <img src={uploadUrl} alt="Preview" className="h-14 object-contain mt-2" />}
            </label>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer">
            Cancel
          </button>
          <button
            onClick={apply}
            className="px-4 py-2 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
          >
            Place Signature on Page
          </button>
        </div>
      </div>
    </div>
  );
}
