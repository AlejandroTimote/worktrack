import { useRef, useState } from 'react'
import { clsx } from 'clsx'

interface Props {
  onSend: (content: string) => Promise<void>
  disabled?: boolean
  placeholder?: string
}

export function MessageInput({ onSend, disabled, placeholder = 'Escribe un mensaje...' }: Props) {
  const [value, setValue] = useState('')
  const [sending, setSending] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  async function handleSend() {
    const content = value.trim()
    if (!content || sending) return
    setSending(true)
    try {
      await onSend(content)
      setValue('')
      if (textareaRef.current) textareaRef.current.style.height = 'auto'
    } catch {
      // error silencioso — el componente padre puede mostrar toast
    } finally {
      setSending(false)
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  function handleInput(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setValue(e.target.value)
    // Auto-resize
    const el = e.target
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  }

  const canSend = value.trim().length > 0 && !disabled && !sending

  return (
    <div className="flex items-end gap-2 px-4 py-3 border-t border-gray-200 bg-white shrink-0">
      <textarea
        ref={textareaRef}
        value={value}
        onChange={handleInput}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        disabled={disabled || sending}
        rows={1}
        className={clsx(
          'flex-1 resize-none rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm',
          'focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent',
          'disabled:bg-gray-50 disabled:text-gray-400',
          'max-h-[120px] overflow-y-auto'
        )}
      />
      <button
        onClick={handleSend}
        disabled={!canSend}
        className={clsx(
          'shrink-0 w-10 h-10 rounded-xl flex items-center justify-center transition-colors',
          canSend
            ? 'bg-primary-600 hover:bg-primary-700 text-white'
            : 'bg-gray-100 text-gray-300 cursor-not-allowed'
        )}
      >
        {sending ? (
          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
        ) : (
          <svg className="w-4 h-4 rotate-90" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
          </svg>
        )}
      </button>
    </div>
  )
}
