import React, { useState } from 'react';
import { FileText, Trash2, X } from 'lucide-react';

interface CookiesModalProps {
  isOpen: boolean;
  cookiesTxt: string;
  onSave: (val: string) => void;
  onClose: () => void;
}

export function CookiesModal({
  isOpen,
  cookiesTxt,
  onSave,
  onClose,
}: CookiesModalProps) {
  const [draft, setDraft] = useState(cookiesTxt);

  if (!isOpen) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraft(reader.result);
      }
    };
    reader.readAsText(file);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cookies-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="w-full max-w-lg rounded-xl border border-white/12 bg-[#12161B] p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="cookies-dialog-title"
              className="font-display text-lg font-semibold text-white"
            >
              Full-Track YouTube Cookies (Optional)
            </h2>
            <p className="mt-1 text-xs text-[#9CA3AF] leading-relaxed">
              Cloud server IPs often trigger YouTube bot verification. Attach a Netscape-format <code className="font-mono text-[#D1D5DB]">cookies.txt</code> file to unlock full-length YouTube audio matching. Cookies stay in memory only for your active download batch and are cleared immediately afterward.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close cookies dialog"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#9CA3AF] hover:bg-white/8 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4">
          <label
            htmlFor="cookies-file-upload"
            className="inline-flex items-center gap-2 rounded-lg border border-white/12 bg-[#171C23] px-3.5 py-2 text-xs font-medium text-[#E6E9EE] hover:bg-[#1E252E] cursor-pointer transition-colors"
          >
            <FileText className="h-3.5 w-3.5 text-[#1DB954]" aria-hidden="true" />
            <span>Upload cookies.txt</span>
          </label>
          <input
            id="cookies-file-upload"
            type="file"
            accept=".txt,text/plain"
            onChange={handleFileUpload}
            className="sr-only"
          />
        </div>

        <div className="mt-3">
          <label
            htmlFor="cookies-textarea"
            className="block text-xs font-medium text-[#9CA3AF] mb-1.5"
          >
            Or paste Netscape cookie lines
          </label>
          <textarea
            id="cookies-textarea"
            rows={6}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="# Netscape HTTP Cookie File"
            spellCheck={false}
            className="w-full rounded-lg border border-white/12 bg-[#0B0E11] p-3 font-mono text-xs text-[#D1D5DB] placeholder:text-[#6B7280] focus:border-[#1DB954] focus:outline-none focus:ring-2 focus:ring-[#1DB954]/30"
          />
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setDraft('');
              onSave('');
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3.5 py-2 text-xs font-medium text-[#9CA3AF] hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear Cookies</span>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/12 px-4 py-2 text-xs font-medium text-[#D1D5DB] hover:bg-white/5 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onSave(draft.trim());
                onClose();
              }}
              className="rounded-lg bg-[#1DB954] px-4 py-2 text-xs font-semibold text-[#06120A] hover:bg-[#22C55E] transition-colors cursor-pointer"
            >
              Save for Session
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
