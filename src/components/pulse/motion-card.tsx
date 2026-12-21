"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface MotionCardProps {
  children: ReactNode;
  className?: string;
  delay?: number;
}

export function MotionCard({
  children,
  className,
  delay = 0,
}: MotionCardProps) {
  const prefersReducedMotion = useReducedMotion();

  if (prefersReducedMotion) {
    return (
      <div
        className={cn(
          "min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs",
          className,
        )}
      >
        {children}
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, delay, ease: "easeOut" }}
      className={cn(
        "min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs",
        className,
      )}
    >
      {children}
    </motion.div>
  );
}
