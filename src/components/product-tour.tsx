'use client';

import * as React from 'react';
import type { TourStep } from '@/lib/tour-steps';

interface ProductTourProps {
  steps: TourStep[];
  isActive: boolean;
  currentStep: number;
  onNext: () => void;
  onBack: () => void;
  onSkip: () => void;
  onFinish: () => void;
}

export function ProductTour({ steps, isActive, currentStep, onNext, onBack, onSkip, onFinish }: ProductTourProps) {
  const [targetRect, setTargetRect] = React.useState<DOMRect | null>(null);
  const [tooltipPos, setTooltipPos] = React.useState({ top: 0, left: 0 });
  const tooltipRef = React.useRef<HTMLDivElement>(null);

  const step = steps[currentStep];
  const isLast = currentStep === steps.length - 1;
  const isFirst = currentStep === 0;

  const calculateTooltipPosition = React.useCallback((rect: DOMRect) => {
    const tooltip = tooltipRef.current;
    const tw = tooltip ? tooltip.offsetWidth : 320;
    const th = tooltip ? tooltip.offsetHeight : 200;
    const padding = 16;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // For wide elements, prefer top/bottom; for tall elements, prefer left/right
    const isWide = rect.width > vw * 0.5;
    const isTall = rect.height > vh * 0.5;

    let left = 0;
    let top = 0;

    if (isWide) {
      // Prefer below, then above
      left = rect.left + rect.width / 2 - tw / 2;
      top = rect.bottom + padding;
      if (top + th > vh - padding) {
        top = rect.top - th - padding;
      }
    } else if (isTall) {
      // Prefer right, then left
      left = rect.right + padding;
      top = rect.top + rect.height / 2 - th / 2;
      if (left + tw > vw - padding) {
        left = rect.left - tw - padding;
      }
    } else {
      // Default: try right, then left, then bottom, then top
      left = rect.right + padding;
      top = rect.top + rect.height / 2 - th / 2;
      if (left + tw > vw - padding) {
        left = rect.left - tw - padding;
      }
      if (left < padding || left + tw > vw - padding) {
        left = rect.left + rect.width / 2 - tw / 2;
        top = rect.bottom + padding;
        if (top + th > vh - padding) {
          top = rect.top - th - padding;
        }
      }
    }

    // Clamp to viewport
    left = Math.max(padding, Math.min(left, vw - tw - padding));
    top = Math.max(padding, Math.min(top, vh - th - padding));

    setTooltipPos({ top, left });
  }, []);

  // Calculate tooltip position after targetRect changes and tooltip is rendered
  React.useLayoutEffect(() => {
    if (!targetRect) return;
    calculateTooltipPosition(targetRect);
  }, [targetRect, calculateTooltipPosition]);

  React.useEffect(() => {
    if (!isActive || !step) return;

    const el = document.querySelector(step.target);
    if (!el) {
      const timer = setTimeout(() => onNext(), 100);
      return () => clearTimeout(timer);
    }

    el.scrollIntoView({ behavior: 'smooth', block: 'center' });

    const measure = () => {
      const rect = el.getBoundingClientRect();
      setTargetRect(rect);
    };

    const timer = setTimeout(measure, 350);
    return () => clearTimeout(timer);
  }, [isActive, currentStep, step, onNext, calculateTooltipPosition]);

  React.useEffect(() => {
    if (!isActive) return;
    const handleResize = () => {
      if (step) {
        const el = document.querySelector(step.target);
        if (el) {
          const rect = el.getBoundingClientRect();
          setTargetRect(rect);
        }
      }
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleResize, true);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleResize, true);
    };
  }, [isActive, step, calculateTooltipPosition]);

  React.useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onSkip();
      } else if (e.key === 'ArrowRight') {
        if (isLast) onFinish();
        else onNext();
      } else if (e.key === 'ArrowLeft' && !isFirst) {
        onBack();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActive, isLast, isFirst, onNext, onBack, onSkip, onFinish]);

  if (!isActive || !step) return null;
  if (!targetRect) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-[9998]"
        style={{ backgroundColor: 'transparent' }}
        onClick={onSkip}
      >
        <div
          className="absolute rounded-lg"
          style={{
            top: targetRect.top - 4,
            left: targetRect.left - 4,
            width: targetRect.width + 8,
            height: targetRect.height + 8,
            boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.6)',
            backgroundColor: 'transparent',
          }}
          onClick={(e) => e.stopPropagation()}
        />
      </div>

      <div
        ref={tooltipRef}
        className="fixed z-[9999] w-80 max-w-[calc(100vw-32px)] rounded-xl border border-neutral-200 bg-white p-5 shadow-2xl"
        style={{ top: tooltipPos.top, left: tooltipPos.left }}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold text-ink">{step.title}</h3>
          <span className="text-xs font-medium text-neutral-400">
            Step {currentStep + 1} of {steps.length}
          </span>
        </div>
        <p className="mb-4 text-sm leading-relaxed text-neutral-600">{step.content}</p>
        <div className="flex items-center justify-between">
          <button
            onClick={onSkip}
            className="text-xs font-medium text-neutral-400 hover:text-neutral-600"
          >
            Skip
          </button>
          <div className="flex gap-2">
            {!isFirst && (
              <button
                onClick={onBack}
                className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:bg-neutral-100"
              >
                Back
              </button>
            )}
            <button
              onClick={isLast ? onFinish : onNext}
              className="rounded-lg bg-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800"
            >
              {isLast ? 'Finish' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}