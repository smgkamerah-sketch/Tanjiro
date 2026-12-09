import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';

interface FeedbackBannerProps {
  type: 'ok' | 'err';
  text: string | null;
  onRetry?: () => void;
  retryLabel?: string;
}

export const FeedbackBanner: React.FC<FeedbackBannerProps> = ({
  type,
  text,
  onRetry,
  retryLabel = 'Coba Lagi',
}) => {
  return (
    <AnimatePresence>
      {text && (
        <motion.div
          key={`${type}-${text}`}
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          role={type === 'err' ? 'alert' : 'status'}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
            type === 'ok'
              ? 'border-[#C7E6D5] bg-[#EDF8F2] text-[#1E8255]'
              : 'border-[#F1C5C9] bg-[#FDF2F3] text-[#A6313D]'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span className="leading-snug">{text}</span>
          </div>
          {onRetry && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5AEB4] bg-white px-3 py-1.5 text-xs font-semibold text-[#A6313D] hover:bg-[#FFF5F6] shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {retryLabel}
            </motion.button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
