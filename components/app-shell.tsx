"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  CircleUserRound,
  Command,
  Film,
  FolderKanban,
  LayoutDashboard,
  Plus,
  Search,
  Settings2,
  Sparkles,
  WandSparkles,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";

interface SystemHealth {
  server: { online: boolean };
  worker: { online: boolean };
  queue: { queued: number; running: number; failed: number };
  gemini: { configured: boolean; available: number };
  media: { ready: boolean };
}

const navigation = [
  { href: "/", label: "Visão geral", icon: LayoutDashboard, match: (path: string) => path === "/" },
  { href: "/#projects", label: "Projetos", icon: FolderKanban, match: (path: string) => path.startsWith("/projects") },
  { href: "/workspace", label: "AI Workspace", icon: WandSparkles, match: (path: string) => path.startsWith("/workspace") },
];

const pageNames: Array<[RegExp, string]> = [
  [/^\/$/, "Visão geral"],
  [/^\/new/, "Novo projeto"],
  [/^\/workspace/, "AI Workspace"],
  [/^\/settings/, "Configurações"],
  [/^\/projects\/[^/]+\/clips/, "Editor de clip"],
  [/^\/projects/, "Projeto"],
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [commandOpen, setCommandOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const pageName = pageNames.find(([pattern]) => pattern.test(pathname))?.[1] ?? "ClipFlow";
  const commandItems = useMemo(() => [
    ...navigation.map((item) => ({ href: item.href, label: item.label, icon: item.icon, group: "Navegação" })),
    { href: "/new", label: "Criar novo projeto", icon: Plus, group: "Ações" },
    { href: "/settings", label: "Configurar Gemini", icon: Settings2, group: "Ações" },
  ].filter((item) => item.label.toLocaleLowerCase("pt-BR").includes(query.toLocaleLowerCase("pt-BR"))), [query]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((value) => !value);
      }
      if (event.key === "Escape") setCommandOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    let active = true;
    async function refreshHealth() {
      try {
        const response = await fetch("/api/system/health", { cache: "no-store" });
        if (!response.ok) throw new Error("health unavailable");
        const data = await response.json() as SystemHealth;
        if (active) setHealth(data);
      } catch {
        if (active) setHealth(null);
      }
    }
    void refreshHealth();
    const timer = window.setInterval(() => void refreshHealth(), 10_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const workerOnline = health?.worker.online === true;
  const pendingJobs = (health?.queue.queued ?? 0) + (health?.queue.running ?? 0);
  const pipelineLabel = !health ? "verificando" : workerOnline ? (pendingJobs ? `${pendingJobs} em andamento` : "worker online") : "worker offline";

  return (
    <MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 320, damping: 30 }}>
      <div className="min-h-dvh bg-void text-white selection:bg-acid selection:text-black">
        <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <div className="absolute -left-52 -top-72 h-[42rem] w-[42rem] rounded-full bg-acid/[0.055] blur-[120px]" />
          <div className="absolute -right-64 top-1/3 h-[36rem] w-[36rem] rounded-full bg-violet-500/[0.05] blur-[130px]" />
          <div className="noise absolute inset-0 opacity-[0.035]" />
        </div>

        <aside className="fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col border-r border-white/[0.07] bg-void/80 px-4 py-5 backdrop-blur-2xl lg:flex">
          <Link className="group mb-8 flex h-11 items-center gap-3 px-2" href="/" aria-label="ClipFlow — início">
            <span className="relative grid size-9 place-items-center overflow-hidden rounded-xl bg-acid text-black shadow-[0_0_32px_rgba(198,255,77,.18)]">
              <Film className="size-[18px] transition-transform duration-500 group-hover:rotate-6 group-hover:scale-110" strokeWidth={2.2} />
              <span className="absolute inset-x-0 bottom-0 h-px bg-black/30" />
            </span>
            <span className="text-[19px] font-extrabold tracking-[-0.04em]">clipflow<span className="text-acid">.</span></span>
          </Link>

          <Link className="mb-7 flex h-11 items-center justify-center gap-2 rounded-2xl bg-white text-sm font-bold text-black shadow-[0_12px_30px_rgba(0,0,0,.25)] transition hover:bg-acid focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acid" href="/new">
            <Plus className="size-4" strokeWidth={2.5} />
            Novo projeto
          </Link>

          <nav className="space-y-1" aria-label="Navegação principal">
            <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.22em] text-white/30">Criar</p>
            {navigation.map((item) => {
              const active = item.match(pathname);
              const Icon = item.icon;
              return (
                <Link key={item.label} className={cn("group relative flex h-11 items-center gap-3 rounded-xl px-3 text-[13px] font-semibold text-white/48 outline-none transition-colors hover:bg-white/[0.05] hover:text-white focus-visible:ring-2 focus-visible:ring-acid/70", active && "bg-white/[0.07] text-white")} href={item.href}>
                  {active && <motion.span layoutId="sidebar-active" className="absolute inset-y-2 -left-4 w-[3px] rounded-r-full bg-acid" />}
                  <Icon className={cn("size-[17px] transition-colors", active ? "text-acid" : "text-white/40 group-hover:text-white/75")} strokeWidth={1.8} />
                  {item.label}
                  {item.label === "AI Workspace" && <span className="ml-auto rounded-md border border-acid/15 bg-acid/10 px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wider text-acid">AI</span>}
                </Link>
              );
            })}
          </nav>

          <div className="mt-auto space-y-3">
            <div className="rounded-[22px] border border-white/[0.08] bg-white/[0.035] p-4">
              <div className="mb-3 flex items-center justify-between"><span className="text-[11px] font-bold text-white/60">Pipeline local</span><span className={cn("flex items-center gap-1.5 text-[10px] font-semibold", workerOnline ? "text-emerald-300" : health ? "text-amber-300" : "text-white/35")}><i className={cn("size-1.5 rounded-full", workerOnline ? "bg-emerald-400 shadow-[0_0_8px_#34d399]" : health ? "bg-amber-300" : "bg-white/20")} />{pipelineLabel}</span></div>
              <div className="mb-3 h-1 overflow-hidden rounded-full bg-white/[0.07]"><motion.span className={cn("block h-full rounded-full", workerOnline ? "bg-gradient-to-r from-acid to-emerald-300" : "bg-amber-300/70")} initial={{ width: 0 }} animate={{ width: workerOnline ? "100%" : health ? "35%" : "12%" }} transition={{ duration: 0.7 }} /></div>
              <p className="text-[10px] leading-relaxed text-white/35">{health?.media.ready ? "FFmpeg pronto" : "FFmpeg indisponível"} · {health?.gemini.configured ? `${health.gemini.available} chave(s) ativa(s)` : "Gemini não configurado"}</p>
            </div>
            <Link className={cn("flex h-11 items-center gap-3 rounded-xl px-3 text-[13px] font-semibold text-white/45 transition hover:bg-white/[0.05] hover:text-white", pathname === "/settings" && "bg-white/[0.07] text-white")} href="/settings"><Settings2 className="size-[17px]" />Configurações</Link>
            <div className="flex items-center gap-3 border-t border-white/[0.07] px-2 pt-4">
              <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-white/15 to-white/[0.04] text-[11px] font-bold ring-1 ring-white/10">FZ</span>
              <span className="min-w-0 flex-1"><strong className="block truncate text-xs">Workspace local</strong><small className="text-[10px] text-white/35">ambiente privado</small></span>
              <CircleUserRound className="size-4 text-white/25" />
            </div>
          </div>
        </aside>

        <div className="relative z-10 min-h-dvh lg:pl-[248px]">
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-white/[0.065] bg-void/72 px-4 backdrop-blur-2xl sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <Link className="grid size-9 place-items-center rounded-xl bg-acid text-black lg:hidden" href="/"><Film className="size-[17px]" /></Link>
              <div className="min-w-0"><p className="text-[9px] font-bold uppercase tracking-[0.2em] text-white/28">ClipFlow Studio</p><strong className="block truncate text-sm tracking-[-0.02em]">{pageName}</strong></div>
            </div>
            <div className="flex items-center gap-2">
              <button className="hidden h-9 min-w-56 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.035] px-3 text-left text-xs text-white/30 transition hover:border-white/15 hover:bg-white/[0.055] hover:text-white/55 sm:flex" onClick={() => setCommandOpen(true)} type="button" aria-haspopup="dialog"><Search className="size-3.5" />Ir para…<span className="ml-auto flex items-center gap-0.5 rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9px] text-white/35"><Command className="size-2.5" />K</span></button>
              <span className={cn("hidden items-center gap-2 rounded-xl border px-3 py-2 text-[10px] font-semibold md:flex", workerOnline ? "border-emerald-400/10 bg-emerald-400/[0.055] text-emerald-300" : health ? "border-amber-300/10 bg-amber-300/[0.05] text-amber-200" : "border-white/[0.08] bg-white/[0.035] text-white/40")}><i className={cn("size-1.5 rounded-full", workerOnline ? "bg-emerald-400" : health ? "bg-amber-300" : "bg-white/25")} />{workerOnline ? "Worker online" : health ? "Worker offline" : "Verificando"}</span>
              <Link className="grid size-9 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.035] text-white/55 transition hover:border-white/15 hover:text-white" href="/settings" aria-label="Configurações"><Settings2 className="size-4" /></Link>
            </div>
          </header>

          <main className="min-h-[calc(100dvh-4rem)] pb-24 lg:pb-0">
            {children}
          </main>
        </div>

        <nav className="fixed inset-x-3 bottom-3 z-40 flex h-16 items-center justify-around rounded-[22px] border border-white/10 bg-[#111316]/90 px-2 shadow-2xl backdrop-blur-2xl lg:hidden" aria-label="Navegação móvel">
          {navigation.map((item) => { const active = item.match(pathname); const Icon = item.icon; return <Link className={cn("relative grid h-12 min-w-16 place-items-center rounded-xl text-white/38", active && "text-acid")} href={item.href} key={item.label} aria-label={item.label}>{active && <motion.span layoutId="mobile-active" className="absolute inset-0 rounded-xl bg-acid/[0.08]" />}<Icon className="relative size-5" /></Link>; })}
          <Link className={cn("relative grid h-12 min-w-16 place-items-center rounded-xl text-white/38", pathname === "/settings" && "text-acid")} href="/settings" aria-label="Configurações"><Settings2 className="size-5" /></Link>
        </nav>

        <AnimatePresence>
          {commandOpen && (
            <motion.div className="fixed inset-0 z-[80] grid place-items-start bg-black/60 px-4 pt-[12vh] backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={() => setCommandOpen(false)}>
              <motion.div role="dialog" aria-modal="true" aria-label="Navegação rápida" className="w-full max-w-xl overflow-hidden rounded-[26px] border border-white/12 bg-[#121417] shadow-[0_30px_100px_rgba(0,0,0,.65)]" initial={{ opacity: 0, scale: 0.96, y: -12 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98, y: -8 }} onMouseDown={(event) => event.stopPropagation()}>
                <div className="flex items-center gap-3 border-b border-white/[0.07] px-5"><Search className="size-4 text-white/35" /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} className="h-16 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/25" placeholder="Buscar página ou ação…" /><button className="grid size-8 place-items-center rounded-lg text-white/30 hover:bg-white/[0.06] hover:text-white" onClick={() => setCommandOpen(false)} type="button" aria-label="Fechar"><X className="size-4" /></button></div>
                <div className="max-h-[50vh] space-y-1 overflow-y-auto p-2">
                  {commandItems.length ? commandItems.map((item) => { const Icon = item.icon; return <Link key={`${item.group}-${item.label}`} className="group flex items-center gap-3 rounded-2xl px-3 py-3 text-sm text-white/65 hover:bg-white/[0.06] hover:text-white" href={item.href} onClick={() => setCommandOpen(false)}><span className="grid size-9 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.035]"><Icon className="size-4" /></span><span><strong className="block text-xs">{item.label}</strong><small className="text-[10px] text-white/28">{item.group}</small></span><ArrowUpRight className="ml-auto size-3.5 opacity-0 transition group-hover:opacity-60" /></Link>; }) : <div className="grid place-items-center px-4 py-12 text-center"><Sparkles className="mb-3 size-5 text-white/25" /><p className="text-xs text-white/35">Nenhum resultado para “{query}”.</p></div>}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
