"use client";

import { useMotionTemplate, useMotionValue, motion } from "motion/react";
import type { MouseEvent, ReactNode } from "react";
import { cn } from "@/lib/cn";

export function SpotlightCard({ children, className, glow = "rgba(198, 255, 77, 0.12)" }: { children: ReactNode; className?: string; glow?: string }) {
  const x = useMotionValue(-200);
  const y = useMotionValue(-200);
  const background = useMotionTemplate`radial-gradient(420px circle at ${x}px ${y}px, ${glow}, transparent 72%)`;

  function track(event: MouseEvent<HTMLElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    x.set(event.clientX - bounds.left);
    y.set(event.clientY - bounds.top);
  }

  return (
    <motion.article
      className={cn("group relative overflow-hidden rounded-[28px] border border-white/[0.08] bg-white/[0.035]", className)}
      onMouseMove={track}
      onMouseLeave={() => { x.set(-200); y.set(-200); }}
      whileHover={{ y: -3, borderColor: "rgba(255,255,255,0.16)" }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
    >
      <motion.div aria-hidden className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100" style={{ background }} />
      <div className="relative h-full">{children}</div>
    </motion.article>
  );
}
