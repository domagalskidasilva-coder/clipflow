# AI Workspace — plano de implementação por fases

Este plano deriva do código auditado. “Pronto” exige evidência executável, não somente arquivos ou interfaces visuais.

## Fase 0 — Auditoria e contratos

Objetivo: entender o produto atual e fixar fronteiras antes das integrações.

- Tarefas: mapear ingestão/análise/render; registrar riscos; criar diagramas; definir capture protocol, analysis result e blueprint schema.
- Dependências: nenhuma.
- Arquivos: `docs/ai-workspace-audit-and-architecture.md`, `lib/workspace/contracts.ts`, `lib/workspace/validation.ts`.
- Riscos: contrato abstrato divergir do renderer real.
- Testes: validação de protocolo, URLs, bounds, zonas e rollback.
- Pronto: cada campo aplicado ao pipeline possui representação compatível ou limitação explícita.

Status: concluída.

## Fase 1 — Fundação persistente e Workspace

Objetivo: criar a área interna, sessões e entidades do fluxo vertical sem quebrar projetos existentes.

- Tarefas: migrations; sessões/messages; references/captures; analyses; tasks; artifacts; patterns; memories; audit; UI IDE criativa.
- Dependências: Fase 0.
- Arquivos: `lib/db.ts`, `lib/workspace/store.ts`, `lib/workspace/files.ts`, `app/workspace/`, `components/ai-workspace.tsx`, `app/globals.css`.
- Riscos: migration em bancos existentes e crescimento de JSON/blobs.
- Mitigação: DDL idempotente, blobs fora do banco, índices por projeto/data.
- Testes: ciclo completo em diretório temporário e regressão da suíte existente.
- Pronto: um projeto legado abre normalmente e um projeto novo possui Workspace persistente.

Status: concluída.

## Fase 2 — Captura Chrome e ponte local

Objetivo: observar contexto com consentimento e entregar payload tipado ao app local.

- Tarefas: MV3; popup; seleção de elemento/região; player/caption; screenshot; fila offline; pairing; token; CORS; rate limiting; idempotência.
- Dependências: Fases 0–1.
- Arquivos: `extension/`, `lib/workspace/bridge.ts`, `app/api/bridge/v1/`, `app/api/workspace/bridge/`.
- Riscos: host permissions excessivas, replay, prompt injection, app offline.
- Mitigação: `activeTab`, hosts somente loopback, request ID, conteúdo sempre não confiável, retry limitado.
- Testes: manifest, token/origin/protocol/rate limit, capture parser.
- Pronto: extensão detecta app, lista projetos e cria uma referência vinculada.

Status: concluída para a captura vertical; arquivos grandes/chunk upload ficam junto da ingestão multimodal profunda.

## Fase 3 — Análise de referência

Objetivo: produzir análise estruturada de layout, hook, caption e ritmo com proveniência.

- Tarefas: transcript observado; amostragem temporal no Chrome; job profundo; ingestão autorizada; cinco keyframes FFmpeg; transcrição Gemini de fallback; classificação; zones; hook; caption stats; ritmo; confidence; limitations; comparação com patterns.
- Dependências: captura persistida.
- Arquivos: `lib/workspace/analysis.ts`, rotas de análise, UI central/inspector.
- Riscos: confundir texto da página com fala; inferir tendência/causalidade com uma amostra.
- Mitigação: status `context_only`, evidência por item, confidence, linguagem não causal, pattern candidato.
- Testes: react fixture multimodal e fixture sem caption/screenshot.
- Pronto: resultado identifica fontes e limitações; nenhuma ausência é preenchida como fato.

Status: concluída para o fluxo vertical. Scene detection, OCR e análise visual por modelo continuam como incremento multimodal.

## Fase 4 — Blueprint, preview e pipeline

Objetivo: converter análise em configuração executável e controlada.

- Tarefas: generator; editor JSON; validator; revisions; SVG preview; approval; before/after/diff; apply; snapshot; rollback.
- Dependências: análise concluída.
- Arquivos: `lib/workspace/blueprints.ts`, `lib/workspace/pipeline.ts`, APIs e UI.
- Riscos: aplicar documento inválido ou versão diferente da visualizada.
- Mitigação: schema estrito, preview/aprovação por versão, bloqueio de edição enquanto aplicado.
- Testes: zonas, lifecycle, restauração exata do preset original.
- Pronto: uma mudança só chega ao `Project` após preview e aprovação; rollback restaura os campos anteriores.

Status: concluída para os controles atuais do pipeline.

## Fase 5 — Render e avaliação

Objetivo: validar a configuração aplicada contra mídia real sem substituir os outputs existentes.

- Tarefas: trecho curto, subtitles, FFmpeg ultrafast, artifact MP4, probe, evaluation scores/findings, cancellation por request signal.
- Dependências: pipeline aplicado e projeto real já analisado.
- Arquivos: `lib/workspace/render-test.ts`, rota `render-test`, artifact API e inspector.
- Riscos: render caro/bloqueio HTTP, projeto sem fonte/clip, falsa precisão editorial.
- Mitigação: máximo de 12 s, timeout, task persistida, checks técnicos objetivos e findings que distinguem estimativas.
- Testes: integração real com FFmpeg/FFprobe em mídia sintética, layout react de fonte única, legendas e validação do MP4 resultante.
- Pronto: MP4 verificável e relatório pós-render ligados à versão de pipeline.

Status: concluída; despacho no worker é evolução recomendada.

## Fase 6 — Memória avançada e Provider Gateway

Objetivo: tornar padrões pesquisáveis/validáveis e executar pipelines multimodais longos.

- Tarefas: CRUD/versionamento/restauração de memória; embeddings locais; dedupe/checksum; estatísticas; provider capability registry; usage ledger; novos jobs por modalidade; scene detection/OCR/transcrição integral.
- Dependências: telemetria de várias análises reais.
- Arquivos prováveis: `lib/providers/`, `lib/workspace/memory/`, `worker/workspace-pipeline.ts`, novas migrations e páginas de settings.
- Riscos: custo, segredo, quota, disco e alucinação multimodal.
- Testes: mock providers, fallback/circuit breaker, resumability/cancel, golden fixtures multimodais.
- Pronto: provider é selecionado por capacidade/política; análise profunda retoma após restart e mantém evidência por modalidade.

Status: planejada.

## Fase 7 — Agentes, tendências e react multi-source

Objetivo: comparar conjuntos de referências e executar blueprints react completos.

- Tarefas: agentes com schemas; paralelismo controlado; benchmark/cluster/recência; assets por zona; face tracking; split layout; A/B; promoção manual de conhecimento.
- Dependências: Fase 6 e dataset mínimo de referências.
- Arquivos prováveis: `lib/agents/`, `lib/trends/`, `lib/media/compositor.ts`, migrations de benchmark/assets.
- Riscos: agentes decorativos, conclusão de tendência com N=1, cópia literal, render pesado.
- Testes: contracts por agente, datasets com casos isolados, composição golden-frame, policy/approval.
- Pronto: tendência exige múltiplas fontes/recência; react usa assets independentes; toda ação ampla respeita política de aprovação.

Status: planejada.

## Matriz do primeiro fluxo vertical

| # | Critério | Implementação/evidência |
| --- | --- | --- |
| 1 | extensão detecta app | handshake v1 e status no popup |
| 2 | envia página/vídeo | capture API e seis ações no popup |
| 3 | cria referência | `workspace_references` |
| 4 | URL/data/metadados | capture/reference normalizados |
| 5 | transcript | captions expostas ou geração via áudio/Gemini no job profundo; sem provider a limitação é explícita |
| 6 | frames-chave | frame atual + até três seeks restauráveis no Chrome + cinco JPEGs distribuídos via FFmpeg |
| 7 | composição | `composition.summary` e confidence |
| 8 | zonas | `LayoutZone[]` e zone map |
| 9 | hook/legenda | blocos estruturados e evidências |
| 10 | análise estruturada | `ReferenceAnalysisResult` versionável por registro |
| 11 | blueprint editável | JSON editor + revisions |
| 12 | evidências | inspector por tipo/confidence/source |
| 13 | preview | SVG artifact vinculado à versão |
| 14 | aprovação | approval obrigatório após preview |
| 15 | aplica pipeline | `applyBlueprint` atualiza somente parâmetros compatíveis |
| 16 | render de teste | FFmpeg de até 12 s para projeto real |
| 17 | avalia resultado | probe + scores/findings persistidos |
| 18 | salva padrão | pattern `CANDIDATE` |
| 19 | registra decisão | memory + audit log |
| 20 | desfaz | snapshot/restauração e status `ROLLED_BACK` |

Os itens 5 e 6 possuem caminho rápido e caminho profundo persistente. O caminho profundo respeita direitos, usa lease/retry e não bloqueia o popup; scene detection, OCR e visão semântica por frame continuam fora desta fundação.

## Validação manual

1. Rode `./scripts/dev.sh` e abra `http://127.0.0.1:3000/workspace`.
2. Carregue `extension/` em `chrome://extensions`.
3. Exiba o token no inspector, pareie e escolha um projeto.
4. Em um vídeo autorizado com captions, clique em **Criar blueprint**.
5. Abra o Workspace pela extensão, confira análise/evidências/limitações.
6. Edite o JSON, salve uma revisão, gere preview e aprove.
7. Confira o diff e aplique.
8. Em projeto real com clips prontos, gere render de teste e reproduza o MP4.
9. Confira evaluation, salve como padrão e clique em **Desfazer aplicação**.
10. Recarregue a página e confirme persistência do padrão, memória e audit log.

Validação automatizada: `./scripts/check.sh` executa lint, testes e build de produção.
