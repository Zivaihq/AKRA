import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence, PanInfo } from 'motion/react';
import { X } from 'lucide-react';

export type DrawerPosition = 'bottom' | 'top' | 'left' | 'right';

export interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  position?: DrawerPosition;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  showCloseButton?: boolean;
}

export function Drawer({
  isOpen,
  onClose,
  position = 'bottom',
  title,
  description,
  children,
  className = '',
  showCloseButton = true,
}: DrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null);

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Position-specific motion animation variants
  const getVariants = () => {
    switch (position) {
      case 'top':
        return {
          initial: { y: '-100%', opacity: 0 },
          animate: { y: 0, opacity: 1 },
          exit: { y: '-100%', opacity: 0 },
        };
      case 'left':
        return {
          initial: { x: '-100%', opacity: 0 },
          animate: { x: 0, opacity: 1 },
          exit: { x: '-100%', opacity: 0 },
        };
      case 'right':
        return {
          initial: { x: '100%', opacity: 0 },
          animate: { x: 0, opacity: 1 },
          exit: { x: '100%', opacity: 0 },
        };
      case 'bottom':
      default:
        return {
          initial: { y: '100%', opacity: 0 },
          animate: { y: 0, opacity: 1 },
          exit: { y: '100%', opacity: 0 },
        };
    }
  };

  // Position-based alignment and sizing styles
  const getPositionStyles = () => {
    switch (position) {
      case 'top':
        return 'top-0 inset-x-0 max-h-[85vh] rounded-b-3xl border-b border-white/15 shadow-2xl';
      case 'left':
        return 'left-0 inset-y-0 w-full max-w-md rounded-r-3xl border-r border-white/15 shadow-2xl';
      case 'right':
        return 'right-0 inset-y-0 w-full max-w-md rounded-l-3xl border-l border-white/15 shadow-2xl';
      case 'bottom':
      default:
        return 'bottom-0 inset-x-0 max-h-[85vh] rounded-t-3xl border-t border-white/15 shadow-2xl';
    }
  };

  // Drag-to-dismiss gesture handling
  const handleDragEnd = (_: any, info: PanInfo) => {
    const threshold = 80;
    const velocityThreshold = 400;

    if (position === 'bottom') {
      if (info.offset.y > threshold || info.velocity.y > velocityThreshold) {
        onClose();
      }
    } else if (position === 'top') {
      if (info.offset.y < -threshold || info.velocity.y < -velocityThreshold) {
        onClose();
      }
    } else if (position === 'left') {
      if (info.offset.x < -threshold || info.velocity.x < -velocityThreshold) {
        onClose();
      }
    } else if (position === 'right') {
      if (info.offset.x > threshold || info.velocity.x > velocityThreshold) {
        onClose();
      }
    }
  };

  const dragAxis = position === 'bottom' || position === 'top' ? 'y' : 'x';

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          {/* Backdrop Blur with smooth fade transition */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            onClick={onClose}
            className="fixed inset-0 bg-[#24221a]/30 backdrop-blur-sm"
            aria-hidden="true"
          />

          {/* Drawer Surface with Drag-to-dismiss gesture */}
          <motion.div
            ref={drawerRef}
            drag={dragAxis}
            dragConstraints={
              position === 'bottom'
                ? { top: 0, bottom: 0 }
                : position === 'top'
                ? { top: 0, bottom: 0 }
                : position === 'left'
                ? { left: 0, right: 0 }
                : { left: 0, right: 0 }
            }
            dragElastic={0.2}
            onDragEnd={handleDragEnd}
            variants={getVariants()}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={{ type: 'spring', damping: 28, stiffness: 240 }}
            className={`fixed spotlight-glass-top text-white/95 border-white/15 backdrop-blur-2xl flex flex-col overflow-hidden z-10 ${getPositionStyles()} ${className}`}
          >
            {/* Handle Bar for Gestures */}
            {position === 'bottom' && (
              <div className="w-full flex items-center justify-center pt-3 pb-1 cursor-grab active:cursor-grabbing">
                <div className="w-10 h-1 rounded-full bg-white/20" />
              </div>
            )}
            {position === 'top' && (
              <div className="w-full flex items-center justify-center pb-3 pt-1 order-last cursor-grab active:cursor-grabbing">
                <div className="w-10 h-1 rounded-full bg-white/20" />
              </div>
            )}

            {/* Header */}
            {(title || showCloseButton) && (
              <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-white/10 shrink-0">
                <div className="min-w-0 flex-1">
                  {typeof title === 'string' ? (
                    <h3 className="text-base font-semibold text-white/95 truncate">{title}</h3>
                  ) : (
                    title
                  )}
                  {description && (
                    <div className="text-xs text-white/50 mt-0.5">
                      {description}
                    </div>
                  )}
                </div>

                {showCloseButton && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="p-1.5 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                    title="Close (Esc)"
                  >
                    <X size={18} />
                  </button>
                )}
              </div>
            )}

            {/* Body */}
            <div className="p-6 overflow-y-auto flex-1 overscroll-contain">
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export default Drawer;
