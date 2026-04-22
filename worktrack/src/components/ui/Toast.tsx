import { createContext, useContext, useState, useCallback, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { clsx } from 'clsx'

type ToastVariant = 'success' | 'warning' | 'danger' | 'info'

interface Toast {
  id: string
  message: string
  title?: string
  variant: ToastVariant
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant, title?: string) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

const VARIANTS: Record<ToastVariant, string> = {
  success: 'bg-success-50 border-success-200 text-success-800',
  warning: 'bg-warning-50 border-warning-200 text-warning-800',
  danger:  'bg-danger-50 border-danger-200 text-danger-800',
  info:    'bg-blue-50 border-blue-200 text-blue-800',
}

const ICONS: Record<ToastVariant, string> = {
  success: '✓',
  warning: '⚠',
  danger:  '✕',
  info:    'ℹ',
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const showToast = useCallback((message: string, variant: ToastVariant = 'info', title?: string) => {
    const id = Math.random().toString(36).slice(2)
    const toast: Toast = { id, message, variant, title }

    setToasts((prev) => [...prev.slice(-4), toast]) // Máx 5 toasts simultáneos

    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 5000)
  }, [])

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {createPortal(
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)]">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={clsx(
                'flex items-start gap-3 px-4 py-3 rounded-xl border shadow-lg',
                'animate-in slide-in-from-right-4 duration-200',
                VARIANTS[t.variant]
              )}
            >
              <span className="text-base font-bold shrink-0 mt-0.5">{ICONS[t.variant]}</span>
              <div className="flex-1 min-w-0">
                {t.title && <p className="font-semibold text-sm">{t.title}</p>}
                <p className="text-sm">{t.message}</p>
              </div>
              <button
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                className="shrink-0 opacity-60 hover:opacity-100 text-xs"
              >
                ✕
              </button>
            </div>
          ))}
        </div>,
        document.body
      )}
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}
