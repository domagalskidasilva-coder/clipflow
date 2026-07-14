"use client";

import type { HTMLMotionProps, Variants } from "motion/react";
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const container: Variants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.07, delayChildren: 0.04 } },
};

const item: Variants = {
  hidden: { opacity: 0, y: 18, filter: "blur(8px)" },
  visible: { opacity: 1, y: 0, filter: "blur(0px)", transition: { type: "spring", stiffness: 280, damping: 28 } },
};

export function PageReveal({ children, className }: { children: ReactNode; className?: string }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      className={className}
      variants={reduced ? undefined : container}
      initial={reduced ? false : "hidden"}
      animate="visible"
    >
      {children}
    </motion.div>
  );
}

export function Reveal({ children, className, delay = 0, ...props }: HTMLMotionProps<"div"> & { children: ReactNode; delay?: number }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      className={className}
      variants={reduced ? undefined : item}
      initial={props.variants ? undefined : reduced ? false : { opacity: 0, y: 16 }}
      animate={props.variants ? undefined : { opacity: 1, y: 0 }}
      transition={props.variants ? undefined : { type: "spring", stiffness: 280, damping: 28, delay }}
      {...props}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  return <motion.div className={cn(className)} variants={item}>{children}</motion.div>;
}
