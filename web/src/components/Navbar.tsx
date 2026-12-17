'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ChevronDown, Menu, Moon, Sun, X } from 'lucide-react';
import { PDF_TOOLS, TOOL_CATEGORIES } from '@/lib/tools-catalog';

export default function Navbar() {
  const [megaOpen, setMegaOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dark, setDark] = useState(false);

  const toggleDark = () => {
    const next = !dark;
    setDark(next);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', next);
    }
  };

  return (
    <header className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-slate-200 shadow-xs">
      <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
        {/* Clickable PDFsphere Uploaded Logo & Brand Impression Slogan */}
        <Link href="/" className="flex items-center gap-2.5 group shrink-0">
          <img
            src="/pdfsphere-logo.png"
            alt="PDFsphere — Next-generation PDF platform"
            className="h-9 w-auto object-contain rounded-md group-hover:scale-[1.03] transition-transform"
          />
          <span className="hidden xl:inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
            Next-generation PDF platform
          </span>
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden lg:flex items-center gap-6 text-sm font-semibold text-slate-700">
          <div
            className="relative"
            onMouseEnter={() => setMegaOpen(true)}
            onMouseLeave={() => setMegaOpen(false)}
          >
            <button
              onClick={() => setMegaOpen(!megaOpen)}
              className="flex items-center gap-1 py-2 hover:text-red-600 transition-colors cursor-pointer"
            >
              <span>All PDF Tools</span>
              <ChevronDown className="w-4 h-4" />
            </button>

            {megaOpen && (
              <div className="absolute left-0 top-full pt-2 w-[900px] max-w-[92vw] z-50">
                <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl p-5 grid grid-cols-4 gap-5 max-h-[82vh] overflow-y-auto">
                  {TOOL_CATEGORIES.map((cat) => (
                    <div key={cat}>
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-red-600 mb-2 pb-1 border-b border-slate-100">
                        {cat}
                      </h4>
                      <div className="flex flex-col gap-1">
                        {PDF_TOOLS.filter((t) => t.category === cat).map((tool) => (
                          <Link
                            key={tool.id}
                            href={`/workspace?tool=${tool.id}`}
                            onClick={() => setMegaOpen(false)}
                            className="text-xs font-medium text-slate-700 hover:text-blue-600 hover:bg-slate-50 px-2 py-1 rounded"
                          >
                            {tool.name}
                          </Link>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <Link href="/workspace" className="hover:text-blue-600 transition-colors">Workspace</Link>
          <Link href="/workspace?tool=ai-assistant" className="hover:text-blue-600 transition-colors">AI Assistant</Link>
          <Link href="/#features" className="hover:text-blue-600 transition-colors">Features</Link>
          <Link href="/#pricing" className="hover:text-blue-600 transition-colors">Free Online</Link>
          <Link href="/dashboard" className="hover:text-blue-600 transition-colors">Library</Link>
          <Link href="/admin" className="text-red-600 hover:text-red-700 font-bold transition-colors">Admin App</Link>
        </nav>

        {/* Actions */}
        <div className="hidden lg:flex items-center gap-3 shrink-0">
          <button
            onClick={toggleDark}
            aria-label="Toggle Theme"
            className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            {dark ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4" />}
          </button>
          <Link href="/dashboard" className="text-sm font-semibold text-slate-700 hover:text-slate-900 px-2">
            Login
          </Link>
          <Link
            href="/dashboard?mode=signup"
            className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold px-4 py-2 rounded-lg shadow-sm transition-colors"
          >
            Sign Up
          </Link>
          <Link
            href="/workspace"
            className="bg-red-600 hover:bg-red-700 text-white text-sm font-bold px-4 py-2 rounded-lg shadow-sm transition-colors"
          >
            Start Free
          </Link>
        </div>

        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700"
          aria-label="Menu"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-4 flex flex-col gap-3 text-sm font-semibold">
          <Link href="/workspace" onClick={() => setMobileOpen(false)}>Open PDF Workspace</Link>
          <Link href="/workspace?tool=ai-assistant" onClick={() => setMobileOpen(false)}>AI Assistant</Link>
          <Link href="/admin" onClick={() => setMobileOpen(false)} className="text-red-600">Admin App (Offline Login)</Link>
          <Link href="/dashboard" onClick={() => setMobileOpen(false)}>Login / Sign Up</Link>
        </div>
      )}
    </header>
  );
}
