"use client";

import { useEffect, useRef, useState } from "react";

/**
 * "How it works" — three concrete stages showing how a portable record grows
 * across authors and platforms, paired with an interactive Travelling Record
 * schematic on desktop and a crisp HTML step bar on mobile.
 */

const STEPS = [
  {
    num: "01",
    code: "01 · PUBLISH",
    shortLabel: "Publish",
    accent: "pine",
    title: "Start where you already work",
    body: "Publish a project on Certified, run a campaign on Ma Earth, or log field data on GainForest. Your projects and updates live in your own account, while funding receipts from platforms link directly to them.",
  },
  {
    num: "02",
    code: "02 · RECOGNIZE",
    shortLabel: "Recognize",
    accent: "ochre",
    title: "Evidence and badges attach to your work",
    body: "A monitoring partner publishes field measurements; a grantmaker awards a badge; peers endorse your organization. Each record stays in its author's account and points back to the same project.",
  },
  {
    num: "03",
    code: "03 · REUSE",
    shortLabel: "Reuse",
    accent: "indigo",
    title: "Carry it into the next review",
    body: "Share one link in your next grant application, directory, or prize. Your projects, funding history, and who stands behind them are already there, with no rebuilding your profile from scratch.",
  },
] as const;

const FRAMES = [
  { x: 36, y: 40, code: "01 · PUBLISH", sub: "Work & funding", dot: "var(--accent-pine)" },
  { x: 236, y: 232, code: "02 · RECOGNIZE", sub: "Data & badges", dot: "var(--accent-ochre)" },
  { x: 436, y: 424, code: "03 · REUSE", sub: "Grants & apps", dot: "var(--accent-indigo)" },
] as const;
const SIZE = 168;

function RecordToken() {
  const layers = [
    { opacity: 0.22, dot: "var(--accent-pine)" },
    { opacity: 0.34, dot: "var(--accent-terracotta)" },
    { opacity: 0.5, dot: "var(--accent-ochre)" },
  ];
  return (
    <g className="lp-story__token">
      {layers.map((layer, i) => (
        <rect
          key={i}
          x={-38}
          y={-18 - i * 8}
          width={76}
          height={44}
          rx={2}
          fill="var(--hc-surface-panel)"
          stroke="currentColor"
          strokeWidth={0.85}
          strokeOpacity={layer.opacity}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <rect
        x={-38}
        y={-42}
        width={76}
        height={44}
        rx={2}
        fill="var(--hc-surface-panel)"
        stroke="currentColor"
        strokeWidth={1.3}
      />
      {/* Four-dot provenance header matching hypercerts.org */}
      <circle cx={-26} cy={-30} r={2.3} fill="var(--accent-pine)" />
      <circle cx={-17} cy={-30} r={2.3} fill="var(--accent-terracotta)" />
      <circle cx={-8} cy={-30} r={2.3} fill="var(--accent-ochre)" />
      <circle cx={1} cy={-30} r={2.3} fill="var(--accent-indigo)" />
      {/* Mini record lines */}
      <line
        x1={-28}
        y1={-19}
        x2={4}
        y2={-19}
        stroke="currentColor"
        strokeWidth={1.1}
        opacity={0.65}
      />
      <line
        x1={-28}
        y1={-12}
        x2={-4}
        y2={-12}
        stroke="currentColor"
        strokeWidth={1}
        opacity={0.35}
      />
      {/* Seal mark on the top layer */}
      <circle cx={22} cy={-20} r={7.5} stroke="var(--accent-pine)" strokeWidth={1.25} />
      <circle cx={22} cy={-20} r={2.2} fill="var(--accent-pine)" />
      {/* Additional layer added on arrival (step 3) */}
      <rect
        className="lp-story__token-new"
        x={-38}
        y={-50}
        width={76}
        height={44}
        rx={2}
        fill="none"
        stroke="var(--accent-indigo)"
        strokeWidth={1.25}
      />
    </g>
  );
}

function FrameInterior({ index, x, y }: { index: number; x: number; y: number }) {
  if (index === 0) {
    return (
      <g opacity={0.42}>
        <line
          x1={x + 16}
          y1={y + 132}
          x2={x + 92}
          y2={y + 132}
          stroke="currentColor"
          strokeWidth={1}
        />
        <line
          x1={x + 16}
          y1={y + 144}
          x2={x + 128}
          y2={y + 144}
          stroke="currentColor"
          strokeWidth={1}
        />
        <circle cx={x + 144} cy={y + 138} r={3} fill="var(--accent-terracotta)" />
      </g>
    );
  }
  if (index === 1) {
    return (
      <g opacity={0.55}>
        <rect
          x={x + 16}
          y={y + 50}
          width={58}
          height={18}
          rx={2}
          stroke="currentColor"
          strokeWidth={0.85}
          opacity={0.55}
        />
        <circle cx={x + 25} cy={y + 59} r={2.5} fill="var(--accent-ochre)" />
        <line
          x1={x + 33}
          y1={y + 59}
          x2={x + 64}
          y2={y + 59}
          stroke="currentColor"
          strokeWidth={1}
          opacity={0.6}
        />

        <rect
          x={x + 82}
          y={y + 50}
          width={68}
          height={18}
          rx={2}
          stroke="currentColor"
          strokeWidth={0.85}
          opacity={0.55}
        />
        <circle cx={x + 91} cy={y + 59} r={2.5} fill="var(--accent-indigo)" />
        <line
          x1={x + 99}
          y1={y + 59}
          x2={x + 140}
          y2={y + 59}
          stroke="currentColor"
          strokeWidth={1}
          opacity={0.6}
        />

        <line
          x1={x + 16}
          y1={y + 134}
          x2={x + 104}
          y2={y + 134}
          stroke="currentColor"
          strokeWidth={1}
          opacity={0.45}
        />
        <line
          x1={x + 16}
          y1={y + 145}
          x2={x + 138}
          y2={y + 145}
          stroke="currentColor"
          strokeWidth={1}
          opacity={0.35}
        />
      </g>
    );
  }
  return (
    <g opacity={0.55}>
      <circle cx={x + 24} cy={y + 56} r={3} fill="var(--accent-pine)" />
      <circle cx={x + 36} cy={y + 56} r={3} fill="var(--accent-terracotta)" />
      <circle cx={x + 48} cy={y + 56} r={3} fill="var(--accent-ochre)" />
      <circle cx={x + 60} cy={y + 56} r={3} fill="var(--accent-indigo)" />
      <rect
        x={x + 16}
        y={y + 124}
        width={42}
        height={24}
        rx={2}
        stroke="currentColor"
        strokeWidth={0.85}
        opacity={0.5}
      />
      <rect
        x={x + 64}
        y={y + 124}
        width={42}
        height={24}
        rx={2}
        stroke="currentColor"
        strokeWidth={0.85}
        opacity={0.5}
      />
      <rect
        x={x + 112}
        y={y + 124}
        width={40}
        height={24}
        rx={2}
        stroke="currentColor"
        strokeWidth={0.85}
        opacity={0.5}
      />
    </g>
  );
}

function DesktopStoryArt() {
  const centers = FRAMES.map((f) => ({ x: f.x + SIZE / 2, y: f.y + SIZE / 2 + 10 }));

  return (
    <div className="lp-story__art lp-story__art--diagonal" aria-hidden="true">
      <svg viewBox="0 0 640 632" fill="none" xmlns="http://www.w3.org/2000/svg">
        {/* Route spine linking all three stages */}
        <path
          d={`M ${centers[0].x} ${centers[0].y} L ${centers[1].x} ${centers[1].y} L ${centers[2].x} ${centers[2].y}`}
          stroke="currentColor"
          strokeWidth={1.1}
          strokeDasharray="3 6"
          opacity={0.34}
          vectorEffect="non-scaling-stroke"
        />
        {FRAMES.map((f, i) => (
          <g key={f.code} className="lp-story__frame" data-frame={i + 1}>
            <rect
              x={f.x}
              y={f.y}
              width={SIZE}
              height={SIZE}
              rx={2}
              fill="var(--hc-surface-panel)"
              stroke="currentColor"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1={f.x}
              y1={f.y + 30}
              x2={f.x + SIZE}
              y2={f.y + 30}
              stroke="currentColor"
              strokeWidth={0.8}
              opacity={0.25}
              vectorEffect="non-scaling-stroke"
            />
            <circle cx={f.x + 15} cy={f.y + 15} r={3} fill={f.dot} />
            <text
              x={f.x + 25}
              y={f.y + 19}
              fill="currentColor"
              fontSize={10.5}
              fontFamily="var(--font-mono)"
              fontWeight={600}
              letterSpacing="0.06em"
            >
              {f.code}
            </text>
            <FrameInterior index={i} x={f.x} y={f.y} />
          </g>
        ))}
        <RecordToken />
      </svg>
    </div>
  );
}

export default function MayaWalkthrough() {
  const [step, setStep] = useState(1);
  const stepRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const idx = stepRefs.current.indexOf(entry.target as HTMLDivElement);
          if (idx !== -1) setStep(idx + 1);
        }
      },
      { rootMargin: "-40% 0px -55% 0px", threshold: 0 },
    );
    for (const el of stepRefs.current) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, []);

  return (
    <section
      className="lp-section lp-section--tint lp-story"
      data-step={step}
      aria-labelledby="lp-story-title"
    >
      <div className="lp-section__inner lp-story__grid">
        <div className="lp-story__sticky">
          <DesktopStoryArt />
        </div>
        <div className="lp-story__steps">
          <header>
            <span className="lp-eyebrow">How it works</span>
            <h2 id="lp-story-title" className="lp-h2">
              How your record grows over time
            </h2>
          </header>
          {/* biome-ignore lint/a11y/useSemanticElements: fieldset breaks 3-column grid layout in WebKit */}
          <div className="lp-story__mobile-bar" role="group" aria-label="How your record grows">
            {STEPS.map((s, i) => (
              <button
                key={s.num}
                type="button"
                aria-pressed={step === i + 1}
                className="lp-story__mobile-pill"
                data-active={step === i + 1}
                onClick={() => setStep(i + 1)}
              >
                <span className={`lp-dot lp-dot--${s.accent}`} aria-hidden />
                <span>{s.shortLabel}</span>
              </button>
            ))}
          </div>
          {STEPS.map((s, i) => (
            <div
              key={s.num}
              ref={(el) => {
                stepRefs.current[i] = el;
              }}
              className="lp-story__step lp-item"
              data-active={step === i + 1}
            >
              <span className="lp-item__num">{s.num}</span>
              <h3 className="lp-item__title">
                <button
                  type="button"
                  className="lp-story__step-btn"
                  aria-pressed={step === i + 1}
                  onClick={() => setStep(i + 1)}
                >
                  {s.title}
                </button>
              </h3>
              <p className="lp-item__body">{s.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
