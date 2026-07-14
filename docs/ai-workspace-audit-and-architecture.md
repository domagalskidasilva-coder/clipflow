# AI Workspace — auditoria e arquitetura

Data da auditoria: 13 de julho de 2026. Fonte de verdade: código deste repositório e `prompt_mestre_ai_workspace_codex.txt`.

## 1. Objetivo entendido

O ClipFlow deve continuar sendo o cérebro local do produto. A extensão Chrome observa contexto externo sob ação explícita; o AI Workspace organiza análise, evidência, blueprint, preview e aprovação; o pipeline existente executa; memória, padrões e auditoria preservam o aprendizado e permitem desfazer mudanças.

Esta entrega implementa a fundação do fluxo vertical prioritário. Ela não tenta antecipar todos os agentes, provedores e modalidades descritos para fases posteriores. A fronteira escolhida é: captura real pelo Chrome → referência persistente → análise estruturada → comparação com padrões → blueprint editável/versionado → preview → aprovação → diff/aplicação → render de teste/avaliação → padrão/memória → rollback.

Suposições conservadoras:

- o produto continua local e single-user;
- `127.0.0.1:3000` é a origem canônica da ponte;
- conteúdo de páginas é sempre dado não confiável, mesmo quando contém frases com aparência de instrução;
- uma legenda exposta pelo player pode servir como transcrição observada; texto da página nunca é rotulado como fala literal;
- o primeiro blueprint adapta os controles que o pipeline atual realmente possui. Zonas com duas fontes são preservadas no contrato, mas um projeto com uma única fonte usa fallback de fonte única no render inicial;
- preview esquemático é barato e ocorre antes da aprovação; render FFmpeg real ocorre após aplicação controlada.

## 2. Auditoria do repositório original

### Stack

| Camada | Tecnologia | Evidência no código |
| --- | --- | --- |
| Web | Next.js 16.2, App Router, React 19.2 | `app/`, `components/`, `package.json` |
| Linguagem | TypeScript 5.9 estrito | `tsconfig.json` |
| Persistência | SQLite via `better-sqlite3`, WAL e foreign keys | `lib/db.ts` |
| Fila | tabela `jobs`, lease, retry e worker separado | `lib/jobs.ts`, `worker/worker.ts` |
| IA | Gemini via `@google/genai`, pool de chaves e cofre AES-256-GCM | `lib/ai/` |
| Mídia | FFmpeg/FFprobe estáticos e `yt-dlp` | `lib/media/`, `lib/ingest.ts` |
| Testes | Vitest, testes de domínio e integração de mídia | `tests/` |
| UI | CSS global próprio, sem design system externo | `app/globals.css` |

### Estrutura e responsabilidades

- `app/`: páginas e handlers HTTP do App Router.
- `components/`: dashboard, criação de projeto, revisão e editor.
- `lib/store.ts`: persistência de projetos como JSON dentro de SQLite.
- `lib/jobs.ts`: fila persistente de `PROCESS_PROJECT`.
- `worker/pipeline.ts`: orquestra ingestão, áudio, Gemini e render.
- `lib/ingest.ts`: download direto protegido contra SSRF ou `yt-dlp` allowlisted.
- `lib/media/`: paths privados, subprocessos sem shell, probe, áudio, ASS e render.
- `lib/ai/`: Gemini, pool/cooldown/failover e cofre local.
- `.clipflow-data/`: banco e segredos locais; ignorado pelo Git.
- `.clipflow-media/`: fontes, work files e outputs; ignorado pelo Git.

### Fluxo original de ingestão

1. `NewProjectForm` envia `POST /api/projects`.
2. `parseCreateProject` valida URL/upload/demo, duração, direitos e presets.
3. URL real enfileira `PROCESS_PROJECT`; upload usa streaming `PUT /source` e só então enfileira.
4. O worker baixa URL permitida ou lê o upload privado.
5. FFprobe valida arquivo regular, tamanho, duração, streams e dimensões.

### Fluxo original de análise

1. Worker extrai FLAC mono/16 kHz do intervalo selecionado.
2. `analyzeAudioWithGemini` mantém uma operação inteira na mesma credencial.
3. O áudio é enviado à Files API, aguardado até `ACTIVE` e removido no `finally`.
4. JSON estrito é normalizado em candidatos, scores, transcript e segmentos temporizados.
5. Palavras recebem timestamps aproximados a partir dos segmentos.

### Fluxo original de edição

- A tela de projeto filtra/favorita clips.
- O editor altera título, crop X, estilo/fonte/posição de legenda e palavras removidas/destacadas.
- `PATCH /clips/:clipId` valida e persiste a edição.
- A edição ainda não disparava nova revisão do MP4.

### Fluxo original de render

1. `renderClip` calcula dimensões por aspect ratio.
2. Gera ASS com safe area e fonte empacotada.
3. FFmpeg faz scale/crop central, H.264, AAC, loudness e `faststart`.
4. FFprobe verifica codec, contêiner, dimensão, duração e áudio.
5. O output é movido atomicamente e servido com HTTP Range.

### Modelos de dados originais

- `Project` contém fonte, janela, presets, status/progresso e `Clip[]`.
- `Clip` contém intervalo, score editorial, transcript, caption preset, crop e output.
- SQLite possuía somente `projects` (JSON) e `jobs`.
- Não existiam entidades para referência, captura, análise, blueprint, aprovação, padrão, memória, artefato ou auditoria.

### Integrações originais

- Gemini Files API e geração estruturada.
- FFmpeg/FFprobe locais.
- `yt-dlp` para YouTube/Vimeo e HTTP(S) direto com DNS/IP/redirect revalidados.
- Nenhuma integração com navegador ou protocolo de extensão.

### Pontos fortes

- validação defensiva de URLs e proteção contra SSRF/DNS rebinding;
- subprocessos sem shell e paths contidos;
- persistência SQLite/WAL simples e adequada ao single-user;
- fila com lease e recuperação após reinício;
- cofre local, mascaramento e pool de credenciais com cooldown;
- outputs tecnicamente verificados, não apenas assumidos;
- tipos estritos e boa suíte de testes para o tamanho do MVP.

### Riscos e dívida técnica encontrados

| Item | Impacto | Decisão nesta fundação |
| --- | --- | --- |
| Projeto inteiro armazenado como JSON | consultas e versionamento ficam difíceis | manter compatibilidade; novas entidades são normalizadas |
| Schema criado ad hoc em `db.ts` | evolução sem ledger explícito | introduzir `schema_migrations` idempotente |
| Worker reconhecia um único tipo de job | análise multimodal bloquearia o popup | adicionar job `ANALYZE_REFERENCE`, alvo tipado, lease/retry e progresso no Workspace |
| Gemini está acoplado ao Google | dificulta seleção por capacidade | documentar Provider Gateway alvo; preservar pool existente |
| Crop único/central | blueprint react de duas fontes não pode ser reproduzido integralmente | aplicar apenas parâmetros compatíveis e declarar fallback/limitação |
| Editor não rerenderiza revisões | diferença entre configuração e MP4 | adicionar render de teste versionado sem alterar os clips originais |
| Sem autenticação de usuário | aceitável apenas em loopback | ponte exige token + origem pareada; app segue local-only |
| Sem observabilidade de ações criativas | usuário não consegue auditar decisões | tarefas, evidências, diff, memórias e audit log |

### Pontos ideais de integração

- App Shell: nova rota `/workspace` sem substituir dashboard/editor.
- SQLite: novas tabelas normalizadas e migrações, mantendo `projects` intacto.
- `Project`: dois ponteiros opcionais (`activeBlueprintId`, `activePipelineVersionId`).
- Render: reutilizar `renderClip` e a verificação existente para teste pós-aplicação.
- Provider: reutilizar status/pool Gemini e manter análise básica local quando não há dado multimodal suficiente.
- Media store: artefatos do Workspace fora do banco, com checksum e metadados no banco.

## 3. Arquitetura atual (antes do Workspace)

```mermaid
flowchart LR
  U[Usuário] --> UI[Next.js UI]
  UI --> API[Project APIs]
  API --> V[Validation]
  V --> DB[(SQLite projects/jobs)]
  API --> Q[Persistent job queue]
  Q --> W[Media worker]
  W --> I[URL/upload ingest]
  I --> FF[FFprobe / FFmpeg]
  FF --> G[Gemini Files API]
  G --> W
  W --> R[H.264/AAC render]
  R --> M[(Private media files)]
  W --> DB
  UI --> O[Range output API]
  O --> M
```

## 4. Arquitetura alvo

### Componentes

```mermaid
flowchart TB
  subgraph Chrome[Chrome MV3 — olhos e ouvidos]
    P[Popup leve]
    CS[Content script sob demanda]
    SW[Service worker + fila offline]
    P --> SW
    SW --> CS
  end

  subgraph LocalBridge[Ponte HTTP local v1]
    HS[Handshake / pairing]
    AU[Token + origem + CORS]
    RL[Rate limit + body limit + idempotência]
  end

  subgraph App[ClipFlow — cérebro]
    WS[AI Workspace]
    OR[Orquestração de ações]
    AN[Analisador por evidências]
    BP[Blueprint service]
    AP[Preview / aprovação / diff]
    PG[Provider Gateway]
    PIPE[Pipeline atual]
    EV[Render test + evaluation]
    WS --> OR
    OR --> AN
    OR --> BP
    BP --> AP
    AN --> PG
    AP --> PIPE
    PIPE --> EV
  end

  subgraph Persistence[Persistência local]
    SQL[(SQLite + migrations)]
    FILES[(Artifacts/media outside DB)]
    MEM[Memories / patterns / audit]
  end

  SW -->|HTTP typed payload| HS
  HS --> AU --> RL --> OR
  OR --> SQL
  AN --> SQL
  BP --> SQL
  AP --> FILES
  EV --> FILES
  OR --> MEM
  MEM --> SQL
```

### Fluxo de dados vertical

```mermaid
sequenceDiagram
  actor User as Usuário
  participant Ext as Extensão Chrome
  participant Bridge as Ponte local
  participant WS as AI Workspace
  participant DB as SQLite/Artifacts
  participant Pipe as Pipeline FFmpeg

  User->>Ext: escolhe projeto e ação explícita
  Ext->>Ext: coleta DOM/CSS/player/captions/screenshot
  Ext->>Bridge: POST capture v1 + token + requestId
  Bridge->>Bridge: valida loopback, origem, token, limite
  Bridge->>DB: Reference + Capture + Artifact + Audit
  Bridge->>WS: analisar (quando solicitado)
  WS->>DB: Analysis + evidências + limitações + Task
  User->>WS: criar/editar Blueprint
  WS->>DB: Blueprint + revision
  User->>WS: gerar preview
  WS->>DB: SVG artifact + preview
  User->>WS: aprovar
  WS->>DB: Approval
  User->>WS: aplicar
  WS->>DB: before/after/diff + pipeline snapshot
  WS->>Pipe: render de teste
  Pipe->>DB: MP4 artifact + Evaluation
  User->>WS: salvar padrão ou desfazer
  WS->>DB: Pattern/Memory ou restore snapshot
```

## 5. Protocolo extensão-app

Escolha: HTTP local versionado. WebSocket não agrega valor ao primeiro fluxo porque o popup é curto e as tarefas podem ser consultadas; Native Messaging aumentaria a instalação e distribuição. O contrato permite adicionar eventos WebSocket na fase de tarefas longas sem mudar os recursos HTTP.

### Handshake e pareamento

1. O app gera `extension-token` com 32 bytes aleatórios, modo `0600`.
2. O usuário copia o token da UI para o popup.
3. `POST /api/bridge/v1/pair` aceita somente origem `chrome-extension://[a-p]{32}`, destino loopback, protocolo `1.0` e token correto.
4. A origem exata é registrada; as demais rotas rejeitam extensões não pareadas.
5. `GET /handshake` retorna versão, horário e capacidades, nunca o token.

### Controles

- `Authorization: Bearer <token>` e comparação constant-time;
- `X-ClipFlow-Protocol: 1.0`;
- CORS reflete somente a origem pareada e envia `Vary: Origin`;
- limite por origem/janela de 60 segundos;
- JSON limitado a 24 MB, no máximo quatro screenshots JPEG/PNG e arquivo individual a 5 MB;
- request ID armazenado no payload e usado para idempotência;
- captura offline na extensão, até três itens, retry exponencial e no máximo cinco tentativas;
- logs/auditoria removem campos com nome de token/secret/credential/key;
- conteúdo DOM/HTML é persistido como `untrusted_observation` e nunca dispara comandos.

### Contrato resumido

```mermaid
classDiagram
  class BrowserCaptureInput {
    +protocolVersion: 1.0
    +requestId: string
    +projectId: string
    +captureType: page|element|region|video
    +desiredAction: save|analyze|blueprint
    +rightsConfirmed: boolean
    +page: BrowserPageContext
    +video?: BrowserVideoContext
    +screenshot?: BrowserScreenshot
    +instruction: string
  }
  class WorkspaceReference {
    +status: CAPTURED|ANALYZING|ANALYZED
    +trustedInstructions: false
  }
  class ReferenceAnalysisResult {
    +classification
    +transcript
    +keyframes
    +composition
    +hook
    +captions
    +rhythm
    +evidence
    +limitations
  }
  BrowserCaptureInput --> WorkspaceReference
  WorkspaceReference --> ReferenceAnalysisResult
```

## 6. Modelo de agentes

O primeiro orquestrador é um serviço de intenção simples e observável, não uma coleção de personas decorativas:

| Papel | Entrada | Ferramentas | Saída atual |
| --- | --- | --- | --- |
| Orquestrador | comando + contexto selecionado | roteamento de ação, tarefas, auditoria | análise, blueprint ou preview |
| Analisador/Avaliador | capture tipada | regras de evidência, padrões | `ReferenceAnalysisResult` |
| Editor | análise | gerador/validator de blueprint | JSON executável |
| Memória | decisões de análise/aplicação | store normalizado | memória de sessão/projeto |
| Crítico | render test | probe técnico + checks de compatibilidade | evaluation e findings |

Pesquisa externa, tendências, código autônomo e paralelismo ficam para fases posteriores. Cada futuro agente deve implementar uma interface com capacidades, entradas, ferramentas permitidas e schema de saída.

## 7. Modelo de memória

```mermaid
flowchart LR
  C[Capture temporária] --> S[Session memory]
  S -->|decisão relevante| P[Project memory]
  A[Analysis] --> PC[Pattern candidate]
  PC -->|aprovação/evidência repetida| K[Validated knowledge]
  P --> V[Version / archive / reject]
  K --> V
```

- `TEMPORARY`: cache/captura transitória.
- `SESSION`: resumo de análise e contexto da conversa.
- `PROJECT`: decisão aplicada, diff e rollback.
- `PATTERN_CANDIDATE`: blueprint salvo como padrão ainda não validado.
- `VALIDATED_KNOWLEDGE`: reservado para promoção manual/evidência futura.

Memória não é histórico bruto: messages, memories, patterns, artifacts e audit logs são entidades separadas. Exclusão/edição/promoção completas entram na fase de memória avançada.

## 8. Modelo de blueprint

O schema `clipflow.blueprint/1` possui origem, autor, confiança, canvas, zonas normalizadas, legenda, edição, regras, exceções, compatibilidade, preview e rollback. Toda edição cria `workspace_blueprint_revisions`; preview e aprovação são vinculados à versão exata.

Invariantes atuais:

- versão inteira positiva;
- IDs de zona únicos;
- zonas não-overlay somam 100% ± 2%;
- enums de canvas/caption/editing compatíveis com o renderer;
- preview desta versão é obrigatório para aprovação;
- aprovação desta versão é obrigatória para aplicação;
- blueprint aplicado não pode ser editado sem rollback;
- aplicação cria snapshot before/after e diff verificável.

## 9. Segurança e privacidade

```mermaid
flowchart LR
  PAGE[DOM/page text<br/>não confiável] --> SAN[Bounds + allowlists + URL validation]
  SAN --> OBS[Observed data]
  USER[Instrução digitada pelo usuário] --> TRUST[Trusted intent]
  OBS --> ANALYZE[Analysis only]
  TRUST --> POLICY[Action policy]
  ANALYZE --> PLAN[Blueprint draft]
  POLICY --> PLAN
  PLAN --> PREVIEW[Preview]
  PREVIEW --> APPROVE[Explicit approval]
  APPROVE --> APPLY[Apply + snapshot]
```

- sem execução de texto vindo de páginas;
- sem segredo no frontend da aplicação, exceto exibição explícita do token local sob ação do usuário;
- screenshot validado por data URL, tamanho e magic bytes; blob fora do SQLite;
- artefatos servidos com `nosniff`, `no-store` e SVG sandboxado;
- o rastreamento do build exclui `.clipflow-data` e `.clipflow-media`, impedindo que banco, credenciais cifradas e vídeos locais entrem no pacote de distribuição;
- permissões da extensão não incluem `<all_urls>`, downloads ou filesystem;
- ações caras/destrutivas permanecem explícitas;
- URLs do pipeline existente continuam sob proteção SSRF.

Risco residual: qualquer processo local do mesmo usuário com acesso ao diretório de dados pode ler o token. Esse é o boundary esperado para um app local single-user; Native Messaging pode elevar o isolamento futuramente.

## 10. Estratégia de providers

O estado original já oferece uma primeira camada robusta do provider Gemini: cofre cifrado, múltiplas chaves, round-robin, seleção de chave saudável, cooldown, retry e status. A arquitetura alvo introduz um gateway por capacidade:

```mermaid
flowchart TB
  Request[Analysis request] --> Router[Capability router]
  Router --> Policy{capability / cost / context}
  Policy --> Gemini[Gemini adapter]
  Policy --> OpenAI[OpenAI adapter futuro]
  Policy --> Anthropic[Anthropic adapter futuro]
  Policy --> Local[Local model adapter futuro]
  Gemini --> Ledger[Usage / health / errors]
  OpenAI --> Ledger
  Anthropic --> Ledger
  Local --> Ledger
```

Nesta fundação, a análise visual básica é local/determinística e sinaliza limitações; o status do Gemini aparece no handshake. Transcrição profunda, visão por frames e seleção dinâmica de modelos são próximas capacidades, sem alterar contratos de domínio.

## 11. Estratégia de armazenamento

- SQLite/WAL para entidades e relacionamentos.
- `schema_migrations` como ledger idempotente.
- JSON somente para documentos flexíveis versionados (`document_json`, `result_json`, metadados), não para a identidade/relacionamentos.
- screenshot, SVG e MP4 fora do banco; checksum SHA-256, tamanho, MIME e path relativo no banco.
- diretórios `0700`, arquivos `0600`.
- `.clipflow-media` continua contendo fontes/work/output do pipeline.
- política de retenção/garbage collection e índice vetorial local ficam para a fase de memória avançada.

## 12. Estado implementado e limitações honestas

Implementado nesta fundação:

- AI Workspace de três colunas, command bar e status bar;
- extensão MV3 com página, elemento, região, vídeo, DOM/CSS allowlisted, player/caption, screenshot e amostragem de até três timestamps com restauração do player;
- pareamento/token/origem/CORS/rate limit/idempotência/fila offline;
- entidades e migrations;
- análise estruturada com evidências, confiança e limitações, seguida opcionalmente de job profundo com ingestão autorizada, cinco keyframes FFmpeg e transcrição Gemini quando captions não existem;
- padrões candidatos e comparação;
- blueprint editável, revisões, preview SVG, aprovação, diff, aplicação e rollback;
- render FFmpeg de teste, avaliação e memória/audit log.

Limitações desta fase:

- players seekable fornecem o frame atual mais até três amostras temporais; o worker também extrai cinco JPEGs distribuídos da mídia autorizada. Detecção de cenas continua como evolução;
- se o player não expõe captions, texto contextual é marcado como não literal enquanto o job profundo gera segmentos temporizados via Gemini. Sem credencial/provider, a indisponibilidade permanece explícita;
- blueprint de react já executa reenquadramento, proporções e faixa de hook no renderer de fonte única; split-screen com conteúdos independentes requer o futuro modelo de assets por zona;
- análises rápidas são síncronas; downloads, OCR, embeddings e visão profunda precisam de jobs canceláveis/retomáveis;
- a command bar roteia intents conhecidos e não expõe raciocínio interno;
- edição completa de memórias, promoção para conhecimento validado, clustering e tendências pertencem às fases seguintes.
