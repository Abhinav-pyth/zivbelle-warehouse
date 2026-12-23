'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/feedback';
import { TUTORIAL_STEPS, FAQ_ITEMS } from './tutorial-data';

export default function TutorialPage() {
  const [activeStep, setActiveStep] = React.useState(0);
  const [openFaq, setOpenFaq] = React.useState<number | null>(null);

  const step = TUTORIAL_STEPS[activeStep];
  const total = TUTORIAL_STEPS.length;

  function goNext() {
    if (activeStep < total - 1) setActiveStep(activeStep + 1);
  }

  function goPrev() {
    if (activeStep > 0) setActiveStep(activeStep - 1);
  }

  return (
    <div>
      <PageHeader
        title="Tutorial"
        description="Learn how to use Zivbelle Inventory Manager. Click a step to get started."
      />

      <div className="flex flex-col gap-6 lg:flex-row">
        {/* Step sidebar */}
        <aside className="w-full shrink-0 lg:w-64">
          <div className="rounded-2xl border border-neutral-200/90 bg-white p-3 shadow-card">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                Steps
              </span>
              <span className="text-xs font-medium text-neutral-400">
                {activeStep + 1} / {total}
              </span>
            </div>
            <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-neutral-100">
              <div
                className="h-full rounded-full bg-ink transition-all duration-300"
                style={{ width: `${((activeStep + 1) / total) * 100}%` }}
              />
            </div>
            <nav className="space-y-0.5">
              {TUTORIAL_STEPS.map((s, i) => (
                <button
                  key={s.id}
                  onClick={() => setActiveStep(i)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                    i === activeStep
                      ? 'bg-ink text-white'
                      : 'text-neutral-700 hover:bg-neutral-100'
                  }`}
                >
                  <span className="text-base">{s.icon}</span>
                  <span className="truncate">{s.title}</span>
                </button>
              ))}
            </nav>
          </div>
        </aside>

        {/* Content area */}
        <div className="min-w-0 flex-1">
          <Card className="p-6">
            <div className="mb-4 flex items-center gap-3">
              <span className="text-2xl">{step.icon}</span>
              <h2 className="text-xl font-bold text-ink">{step.title}</h2>
            </div>

            <div className="space-y-5">
              {step.sections.map((section, si) => (
                <div key={si}>
                  <h3 className="mb-2 text-sm font-semibold uppercase tracking-wider text-neutral-500">
                    {section.heading}
                  </h3>
                  <ol className="space-y-2">
                    {section.content.map((item, ci) => (
                      <li key={ci} className="flex gap-3 text-sm leading-relaxed text-neutral-700">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-xs font-semibold text-neutral-500">
                          {ci + 1}
                        </span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>

            {/* Navigation buttons */}
            <div className="mt-6 flex items-center justify-between border-t border-neutral-100 pt-4">
              <Button variant="secondary" onClick={goPrev} disabled={activeStep === 0}>Back</Button>
              <Button onClick={goNext} disabled={activeStep === total - 1}>Next</Button>
            </div>
          </Card>

          {/* FAQ section */}
          <Card className="mt-6 p-6">
            <h2 className="mb-4 text-base font-semibold tracking-tight text-ink">Frequently Asked Questions</h2>
            <div className="space-y-2">
              {FAQ_ITEMS.map((faq, i) => (
                <div key={i} className="rounded-lg border border-neutral-100">
                  <button
                    onClick={() => setOpenFaq(openFaq === i ? null : i)}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-ink transition-colors hover:bg-neutral-50"
                  >
                    <span>{faq.question}</span>
                    <span className="ml-2 shrink-0 text-neutral-400">
                      {openFaq === i ? '−' : '+'}
                    </span>
                  </button>
                  {openFaq === i && (
                    <div className="border-t border-neutral-100 px-4 py-3 text-sm leading-relaxed text-neutral-600">
                      {faq.answer}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}