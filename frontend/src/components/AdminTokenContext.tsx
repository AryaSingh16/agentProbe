import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';

interface AdminTokenContextValue {
  adminToken: string;
  setAdminToken: (token: string) => void;
  requestAdminToken: (reason?: string) => Promise<string | null>;
}

const AdminTokenContext = createContext<AdminTokenContextValue>({
  adminToken: '',
  setAdminToken: () => {},
  requestAdminToken: async () => null,
});

export function useAdminToken() {
  return useContext(AdminTokenContext);
}

export const AdminTokenProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [adminToken, setAdminToken] = useState<string>('');
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [reason, setReason] = useState<string>('');
  const [inputValue, setInputValue] = useState<string>('');
  const resolverRef = useRef<((value: string | null) => void) | null>(null);

  const requestAdminToken = useCallback((promptReason?: string) => {
    setReason(promptReason || 'Enter your admin token to continue.');
    setInputValue('');
    setModalOpen(true);
    return new Promise<string | null>((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  const handleClose = useCallback((result: string | null) => {
    setModalOpen(false);
    setInputValue('');
    const resolver = resolverRef.current;
    resolverRef.current = null;
    if (resolver) resolver(result);
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, handleClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    setAdminToken(trimmed);
    handleClose(trimmed);
  };

  return (
    <AdminTokenContext.Provider value={{ adminToken, setAdminToken, requestAdminToken }}>
      {children}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => handleClose(null)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmit}
            className="bg-slate-900 border border-slate-700 rounded-xl max-w-md w-full p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
              <Lock className="w-4 h-4 text-indigo-400" />
              <h3 className="font-bold text-white text-base">Admin Token Required</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{reason}</p>
            <div className="space-y-1">
              <label htmlFor="admin-token-input" className="text-xs text-slate-400 block">
                Admin token
              </label>
              <input
                id="admin-token-input"
                type="password"
                autoComplete="off"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Paste token"
                className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded text-white text-xs font-mono focus:outline-none focus:ring-1 focus:ring-indigo-500"
                autoFocus
              />
            </div>
            <p className="text-[11px] text-slate-500">
              Stored in memory for this tab only and cleared when you reload the page.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleClose(null)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!inputValue.trim()}
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded text-xs font-semibold"
              >
                Submit token
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminTokenContext.Provider>
  );
};
