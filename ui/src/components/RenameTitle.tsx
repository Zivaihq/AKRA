import React, { useState, useRef, useEffect } from 'react';
import { Pencil, Check, X } from 'lucide-react';

interface RenameTitleProps {
  value: string;
  onCommit: (name: string) => void;
  onActivate?: () => void;
  showEditButton?: boolean;
  className?: string;
  inputClassName?: string;
}

export function RenameTitle({
  value,
  onCommit,
  onActivate,
  showEditButton = true,
  className = 'min-w-0 flex-1 truncate text-[13px] font-semibold text-white',
  inputClassName = 'min-w-0 flex-1 rounded bg-white/10 px-1.5 py-0.5 text-[13px]',
}: RenameTitleProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [text, setText] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setText(value);
  }, [value]);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  const handleSave = () => {
    const trimmed = text.trim();
    if (trimmed && trimmed !== value) {
      onCommit(trimmed);
    } else {
      setText(value);
    }
    setIsEditing(false);
  };

  const handleCancel = () => {
    setText(value);
    setIsEditing(false);
  };

  if (isEditing) {
    return (
      <div
        className="flex w-full items-center gap-1.5 px-2.5 py-1"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSave();
            if (e.key === 'Escape') handleCancel();
          }}
          className={`${inputClassName} text-white border border-white/20 outline-none`}
          placeholder="Bot name..."
        />
        <button
          type="button"
          onClick={handleSave}
          title="Save name"
          className="p-1 rounded hover:bg-white/10 text-emerald-400"
        >
          <Check size={13} />
        </button>
        <button
          type="button"
          onClick={handleCancel}
          title="Cancel"
          className="p-1 rounded hover:bg-white/10 text-white/50 hover:text-white"
        >
          <X size={13} />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        onActivate?.();
        setIsEditing(true);
      }}
      title="Click to rename bot"
      className="group flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[13px] text-white/70 transition-colors hover:bg-white/10 hover:text-white"
    >
      <span className={className}>{value}</span>
      {showEditButton && (
        <span
          title="Rename"
          className="opacity-40 group-hover:opacity-100 transition-opacity ml-auto"
        >
          <Pencil size={12} className="text-white/60 group-hover:text-white" />
        </span>
      )}
    </button>
  );
}
