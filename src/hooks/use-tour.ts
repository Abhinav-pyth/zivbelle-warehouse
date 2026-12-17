import * as React from 'react';

const STORAGE_KEY = 'has_completed_onboarding_tour';

export function useTour(stepCount: number) {
  const [isActive, setIsActive] = React.useState(false);
  const [currentStep, setCurrentStep] = React.useState(0);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const completed = localStorage.getItem(STORAGE_KEY);
    if (!completed) {
      const timer = setTimeout(() => {
        setIsActive(true);
      }, 600);
      return () => clearTimeout(timer);
    }
  }, []);

  const next = React.useCallback(() => {
    setCurrentStep((prev) => {
      if (prev >= stepCount - 1) {
        setIsActive(false);
        localStorage.setItem(STORAGE_KEY, 'true');
        return 0;
      }
      return prev + 1;
    });
  }, [stepCount]);

  const back = React.useCallback(() => {
    setCurrentStep((prev) => Math.max(0, prev - 1));
  }, []);

  const skip = React.useCallback(() => {
    setIsActive(false);
    localStorage.setItem(STORAGE_KEY, 'true');
    setCurrentStep(0);
  }, []);

  const finish = React.useCallback(() => {
    setIsActive(false);
    localStorage.setItem(STORAGE_KEY, 'true');
    setCurrentStep(0);
  }, []);

  const start = React.useCallback(() => {
    setCurrentStep(0);
    setIsActive(true);
  }, []);

  return { isActive, currentStep, next, back, skip, finish, start };
}