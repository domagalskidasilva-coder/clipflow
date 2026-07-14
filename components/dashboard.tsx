"use client";

import Link from "next/link";
import { motion } from "motion/react";
import {
  ArrowRight,
  Check,
  Clock3,
  Film,
  Play,
  Plus,
  ScanLine,
  Sparkles,
  WandSparkles,
  Zap,
} from "lucide-react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { PageReveal, StaggerItem } from "@/components/ui/reveal";
import { SpotlightCard } from "@/components/ui/spotlight-card";
import { formatRelativeDate } from "@/lib/format";
import type { Project } from "@/lib/types";
import { cn } from "@/lib/cn";

export function Dashboard({ projects }: { projects: Project[] }) {
  const clips = projects.reduce((total, project) => total + project.clips.length, 0);
  const renderedClips = projects.reduce((total, project) => total + project.clips.filter((clip) => clip.outputReady).length, 0);
  const minutes = projects.reduce((total, project) => total + project.creditsUsed, 0);

  return (
    <PageReveal className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6 sm:py-9 lg:px-9 lg:py-10 xl:px-12">
      <StaggerItem>
        <section className="relative grid min-h-[520px] overflow-hidden rounded-[34px] border border-white/[0.08] bg-[#111316] lg:grid-cols-[1.04fr_.96fr]">
          <div aria-hidden className="absolute inset-0 bg-[radial-gradient(circle_at_12%_18%,rgba(198,255,77,.12),transparent_27%),linear-gradient(115deg,transparent_47%,rgba(255,255,255,.025)_47%)]" />
          <div className="relative z-10 flex flex-col justify-center px-6 py-12 sm:px-10 lg:px-14 xl:px-16">
            <div className="mb-7 flex w-max items-center gap-2 rounded-full border border-acid/15 bg-acid/[0.07] px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.2em] text-acid">
              <Sparkles className="size-3" /> Estúdio de conteúdo com IA
            </div>
            <h1 className="max-w-3xl text-[clamp(3.4rem,7vw,7.6rem)] font-black leading-[0.82] tracking-[-0.075em] text-white">
              Um vídeo.<br /><span className="font-display font-normal uppercase tracking-[-0.025em] text-acid">Uma semana</span><br />de conteúdo.
            </h1>
            <p className="mt-7 max-w-xl text-sm font-medium leading-7 text-white/48 sm:text-[15px]">
              Envie uma conversa. O Gemini encontra os momentos; o ClipFlow enquadra, legenda e prepara cada história para publicar.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link className="group flex h-12 items-center gap-3 rounded-2xl bg-acid px-5 text-sm font-extrabold text-black shadow-[0_14px_40px_rgba(198,255,77,.12)] transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acid" href="/new">
                <Plus className="size-4" strokeWidth={2.6} /> Criar novo projeto
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
              </Link>
              <Link className="flex h-12 items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.035] px-5 text-sm font-bold text-white/70 transition hover:border-white/20 hover:bg-white/[0.065] hover:text-white" href="/workspace">
                <WandSparkles className="size-4 text-violet-300" /> Abrir AI Workspace
              </Link>
            </div>
          </div>

          <StudioPreview />
        </section>
      </StaggerItem>

      <section className="mt-5 grid gap-3 md:grid-cols-3" aria-label="Resumo do uso">
        <StaggerItem>
          <MetricCard icon={ScanLine} label="Clips encontrados" value={clips} note="momentos prontos para revisão" />
        </StaggerItem>
        <StaggerItem>
          <MetricCard icon={Clock3} label="Minutos analisados" value={minutes} suffix=" min" note="conteúdo processado" glow="rgba(167,139,250,.14)" iconClass="bg-violet-400/10 text-violet-300" />
        </StaggerItem>
        <StaggerItem>
          <MetricCard icon={Film} label="MP4s renderizados" value={renderedClips} note="arquivos finalizados" glow="rgba(52,211,153,.13)" iconClass="bg-emerald-400/10 text-emerald-300" />
        </StaggerItem>
      </section>

      <StaggerItem>
        <section className="mt-12 scroll-mt-24" id="projects">
          <div className="mb-5 flex items-end justify-between gap-4">
            <div>
              <p className="mb-2 text-[10px] font-extrabold uppercase tracking-[0.2em] text-acid">Biblioteca</p>
              <h2 className="text-2xl font-extrabold tracking-[-0.045em] sm:text-3xl">Projetos recentes</h2>
            </div>
            <Link className="group flex items-center gap-2 text-xs font-bold text-white/45 transition hover:text-white" href="/new">Novo projeto <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" /></Link>
          </div>

          <div className="overflow-hidden rounded-[28px] border border-white/[0.08] bg-white/[0.025]">
            {projects.length ? projects.map((project, index) => <ProjectRow project={project} index={index} key={project.id} />) : <EmptyProjects />}
          </div>
        </section>
      </StaggerItem>

      <StaggerItem>
        <section className="relative mt-5 grid overflow-hidden rounded-[30px] border border-violet-300/10 bg-[linear-gradient(115deg,rgba(139,92,246,.12),rgba(255,255,255,.025)_45%,rgba(198,255,77,.06))] p-6 sm:p-8 lg:grid-cols-[1fr_auto] lg:items-center lg:px-10">
          <div aria-hidden className="absolute -right-20 -top-32 size-72 rounded-full bg-violet-400/10 blur-[80px]" />
          <div className="relative">
            <span className="mb-4 grid size-10 place-items-center rounded-2xl border border-violet-300/15 bg-violet-400/10 text-violet-200"><WandSparkles className="size-[18px]" /></span>
            <h2 className="text-2xl font-extrabold tracking-[-0.045em]">Veja uma referência. Transforme em pipeline.</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-white/43">Capture referências visuais, extraia padrões e teste blueprints versionados com aprovação antes de aplicar.</p>
          </div>
          <Link className="relative mt-6 flex h-11 items-center justify-center gap-2 rounded-2xl bg-white px-5 text-xs font-extrabold text-black transition hover:bg-acid lg:mt-0" href="/workspace">Explorar Workspace <ArrowRight className="size-3.5" /></Link>
        </section>
      </StaggerItem>
    </PageReveal>
  );
}

function MetricCard({ icon: Icon, label, value, suffix, note, glow, iconClass }: {
  icon: typeof ScanLine;
  label: string;
  value: number;
  suffix?: string;
  note: string;
  glow?: string;
  iconClass?: string;
}) {
  return (
    <SpotlightCard className="min-h-40" glow={glow}>
      <div className="flex h-full items-start justify-between p-5 sm:p-6">
        <div>
          <p className="mb-5 text-[10px] font-bold uppercase tracking-[0.18em] text-white/30">{label}</p>
          <strong className="block text-4xl font-black tracking-[-0.065em]"><AnimatedNumber value={value} suffix={suffix} /></strong>
          <small className="mt-1.5 block text-[11px] text-white/32">{note}</small>
        </div>
        <span className={cn("grid size-10 place-items-center rounded-2xl bg-acid/10 text-acid", iconClass)}><Icon className="size-[18px]" strokeWidth={1.8} /></span>
      </div>
    </SpotlightCard>
  );
}

function ProjectRow({ project, index }: { project: Project; index: number }) {
  const ready = project.status === "READY";
  const failed = project.status === "FAILED";
  const averageScore = ready && project.clips.length
    ? Math.round(project.clips.reduce((sum, clip) => sum + clip.score.overall, 0) / project.clips.length)
    : null;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.16 + index * 0.045 }} className="border-b border-white/[0.065] last:border-0">
      <Link className="group grid min-h-[88px] items-center gap-4 px-4 py-4 transition hover:bg-white/[0.035] sm:px-6 md:grid-cols-[minmax(260px,1.6fr)_minmax(150px,.8fr)_100px_70px_24px]" href={`/projects/${project.id}`}>
        <div className="flex min-w-0 items-center gap-4">
          <span className={cn("relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/10", index % 3 === 0 ? "bg-[linear-gradient(145deg,#39433c,#171a18)]" : index % 3 === 1 ? "bg-[linear-gradient(145deg,#43385a,#19161f)]" : "bg-[linear-gradient(145deg,#594039,#1d1816)]") }>
            <span className="absolute inset-x-1.5 bottom-2 flex items-end justify-center gap-[2px]">{[4, 8, 12, 6, 10].map((height, bar) => <i className="w-[2px] rounded-full bg-acid/70" style={{ height }} key={bar} />)}</span>
            <Play className="relative -mt-1 size-3.5 fill-white/60 text-white/60" />
          </span>
          <span className="min-w-0"><strong className="block truncate text-sm font-extrabold tracking-[-0.025em] text-white/88 transition group-hover:text-acid">{project.name}</strong><small className="mt-1 block truncate text-[10px] text-white/30">{project.sourceName} · {project.durationMinutes} min</small></span>
        </div>
        <span className="hidden text-[11px] font-semibold text-white/48 md:block">{ready ? `${project.clips.length} clips encontrados` : project.currentStage}<small className="mt-1 block font-medium text-white/25">{formatRelativeDate(project.updatedAt)}</small></span>
        <span className={cn("w-max rounded-full border px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-wider", ready ? "border-emerald-300/15 bg-emerald-400/[0.07] text-emerald-300" : failed ? "border-red-300/15 bg-red-400/[0.07] text-red-300" : "border-amber-300/15 bg-amber-400/[0.07] text-amber-200")}>
          {ready ? "Pronto" : failed ? "Falhou" : `${project.progress}%`}
        </span>
        <span className="hidden text-right md:block"><strong className="text-lg tracking-[-0.04em] text-white/72">{averageScore ?? "—"}</strong><small className="block text-[8px] font-bold uppercase tracking-wider text-white/23">score</small></span>
        <ArrowRight className="hidden size-4 text-white/20 transition group-hover:translate-x-1 group-hover:text-acid md:block" />
      </Link>
    </motion.div>
  );
}

function EmptyProjects() {
  return (
    <div className="grid place-items-center px-6 py-16 text-center">
      <span className="mb-4 grid size-12 place-items-center rounded-2xl border border-white/10 bg-white/[0.035] text-acid"><Film className="size-5" /></span>
      <h3 className="text-lg font-extrabold tracking-[-0.035em]">Sua biblioteca começa aqui.</h3>
      <p className="mt-2 max-w-sm text-xs leading-5 text-white/35">Crie o primeiro projeto para transformar um vídeo longo em histórias curtas.</p>
      <Link className="mt-5 flex h-10 items-center gap-2 rounded-xl bg-acid px-4 text-xs font-extrabold text-black" href="/new"><Plus className="size-3.5" /> Novo projeto</Link>
    </div>
  );
}

function StudioPreview() {
  return (
    <div className="relative hidden min-h-[520px] overflow-hidden border-l border-white/[0.055] bg-[#0c0e10] md:block">
      <div aria-hidden className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,.025)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.025)_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:linear-gradient(to_bottom,black,transparent)]" />
      <div className="absolute left-7 top-7 flex items-center gap-2 rounded-full border border-white/10 bg-black/35 px-3 py-2 text-[9px] font-bold uppercase tracking-[0.16em] text-white/38 backdrop-blur-xl"><i className="size-1.5 rounded-full bg-red-400 shadow-[0_0_8px_#f87171]" /> Sessão 04 · editando</div>

      <motion.div className="absolute left-[10%] top-[15%] aspect-[9/16] h-[72%] max-h-[390px] overflow-hidden rounded-[26px] border border-white/15 bg-[radial-gradient(circle_at_50%_24%,#38503f,transparent_30%),linear-gradient(165deg,#202722,#0d0f0e)] shadow-[0_35px_80px_rgba(0,0,0,.6)]" initial={{ opacity: 0, x: 30, rotate: 2 }} animate={{ opacity: 1, x: 0, rotate: -4 }} transition={{ duration: 0.8, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}>
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_70%,rgba(198,255,77,.12),transparent_25%)]" />
        <span className="absolute left-1/2 top-[22%] h-[39%] w-[47%] -translate-x-1/2 rounded-[50%_50%_38%_38%] bg-[linear-gradient(#323b35,#151917)] before:absolute before:left-1/2 before:top-[-31%] before:h-[45%] before:w-[62%] before:-translate-x-1/2 before:rounded-full before:bg-[#232a25]" />
        <p className="absolute inset-x-5 bottom-[18%] text-center text-[clamp(1.05rem,2.2vw,1.75rem)] font-black uppercase leading-[.9] tracking-[-.055em] drop-shadow-lg">Uma ideia vira<br /><span className="text-acid">uma semana.</span></p>
        <span className="absolute bottom-4 left-4 right-4 flex h-1.5 overflow-hidden rounded-full bg-white/10"><motion.i className="h-full rounded-full bg-acid" initial={{ width: "8%" }} animate={{ width: ["8%", "74%", "8%"] }} transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }} /></span>
      </motion.div>

      <motion.div className="absolute right-[7%] top-[26%] aspect-[9/16] h-[58%] max-h-[320px] overflow-hidden rounded-[23px] border border-white/10 bg-[linear-gradient(155deg,#29213b,#111015)] shadow-[0_30px_70px_rgba(0,0,0,.55)]" initial={{ opacity: 0, x: 46, rotate: -2 }} animate={{ opacity: 0.62, x: 0, rotate: 5 }} transition={{ duration: 0.9, delay: 0.34, ease: [0.22, 1, 0.36, 1] }}>
        <span className="absolute left-1/2 top-[26%] size-20 -translate-x-1/2 rounded-full bg-violet-300/10 blur-xl" />
        <p className="absolute inset-x-4 bottom-12 text-center text-xl font-black uppercase leading-[.9] tracking-[-.05em]">Menos posts.<br /><span className="text-violet-300">Mais intenção.</span></p>
      </motion.div>

      <motion.div className="absolute bottom-8 right-7 w-[48%] rounded-2xl border border-white/10 bg-[#15181b]/90 p-4 shadow-2xl backdrop-blur-xl" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7 }}>
        <div className="mb-3 flex items-center justify-between text-[9px] font-bold uppercase tracking-wider text-white/34"><span>Score editorial</span><span className="flex items-center gap-1 text-emerald-300"><Check className="size-3" /> aprovado</span></div>
        <div className="flex items-end gap-1.5">{[40, 72, 53, 88, 64, 95, 74, 82, 58, 91].map((height, index) => <motion.span className={cn("flex-1 rounded-sm", index === 5 ? "bg-acid" : "bg-white/13")} initial={{ height: 2 }} animate={{ height: `${height * .42}px` }} transition={{ delay: .85 + index * .04 }} key={index} />)}</div>
      </motion.div>

      <motion.span className="absolute left-[7%] top-[66%] grid size-12 place-items-center rounded-full border border-acid/30 bg-acid text-black shadow-[0_0_35px_rgba(198,255,77,.18)]" animate={{ scale: [1, 1.06, 1] }} transition={{ duration: 2.4, repeat: Infinity }}><Zap className="size-5 fill-black" /></motion.span>
    </div>
  );
}
