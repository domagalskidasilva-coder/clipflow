# ClipFlow

MVP local que transforma vídeos longos em clips legendados e MP4s prontos para baixar.

## O que já funciona

- Criação URL-first, upload de arquivo ou modo Demo.
- Configuração de trecho, quantidade, duração, proporção, idioma e direção editorial.
- Formatos 9:16, 1:1 e 16:9.
- Três estilos, quatro fontes e três posições de legenda.
- Upload real em streaming, limitado a 2 GB.
- URL direta pública com DNS/IP/redirects validados; YouTube e Vimeo por `yt-dlp` allowlisted.
- Fila persistente SQLite/WAL e worker separado, com lease e recuperação após reinício.
- FFprobe para validar a mídia e descobrir sua duração real.
- Extração FLAC e análise pela Gemini Files API na mesma credencial do começo ao fim.
- Transcrição segmentada, timestamps aproximados, candidatos e scores editoriais reais.
- Render H.264/AAC com FFmpeg, legendas ASS, loudness e `faststart`.
- Preview, download e streaming HTTP Range dos resultados.
- Filtros, favoritos e editor de revisão.
- AI Workspace local com referências, análise por evidências, blueprints versionados, preview, aprovação, diff, render de teste, memória e rollback.
- Extensão Chrome Manifest V3 para página, elemento, região, vídeo, DOM/CSS, captions e screenshot por ação explícita.

O modo Demo continua fictício e serve apenas para conhecer a interface.

## Rodar localmente

O Node.js 24 foi instalado no diretório do usuário.

```bash
cd /home/fxzin/clipflow
export PATH="/home/fxzin/.local/node-v24.18.0-linux-x64/bin:$PATH"
npm install
./scripts/setup-media-tools.sh
./scripts/dev.sh
```

`dev.sh` inicia o Next.js e o worker de mídia. Abra `http://127.0.0.1:3000`.

O AI Workspace fica em `http://127.0.0.1:3000/workspace`. Para instalar a extensão local, carregue a pasta `extension/` sem compactação em `chrome://extensions`, exiba o token no inspector do Workspace e faça o pareamento no popup. Consulte [`extension/README.md`](extension/README.md).

Para executar lint, testes e o build:

```bash
./scripts/check.sh
```

## Como o pipeline funciona

```text
URL ou upload
→ armazenamento privado local
→ FFprobe
→ áudio FLAC do trecho escolhido
→ Gemini Files API
→ candidatos e legendas temporizadas
→ FFmpeg
→ MP4 para preview/download
```

Projetos e jobs ficam em `.clipflow-data/clipflow.db`; fontes e outputs ficam em `.clipflow-media/`. Excluir um projeto também remove sua mídia. O arquivo enviado ao Gemini é removido ao final da operação; a Files API também possui expiração própria.

As fontes são empacotadas em `assets/fonts/` sob OFL. FFmpeg e FFprobe vêm das dependências do projeto. `YT_DLP_PATH`, `FFMPEG_PATH` e `FFPROBE_PATH` permitem substituir os binários. Downloads por URL priorizam H.264 e são limitados a 1080p por padrão; ajuste com `CLIPFLOW_MAX_SOURCE_HEIGHT` se necessário.

## Limites atuais

- Até 2 GB, 120 minutos e 10 clips por projeto.
- O Gemini fornece timestamps por segmento; palavras individuais são distribuídas aproximadamente dentro de cada segmento.
- O enquadramento inicial usa crop central/manual. Ainda não há rastreamento automático de rosto.
- Alterações feitas no editor são salvas, mas ainda não criam automaticamente uma nova revisão do MP4.
- YouTube/Vimeo dependem das regras e disponibilidade desses provedores. Use somente conteúdo autorizado.

O servidor de desenvolvimento é vinculado a `127.0.0.1`. Não exponha esta versão na internet nem use vídeos confidenciais de clientes: ainda não existem autenticação ou isolamento por workspace.

## Próximas entregas para produção

1. Autenticação, autorização e isolamento por workspace.
2. Upload retomável e object storage.
3. Fila distribuída e PostgreSQL para múltiplas instâncias.
4. Speech-to-Text dedicado para timestamps por palavra e diarização.
5. Rastreamento de rosto e reenquadramento automático.
6. Rerender versionado após edição e exportação em lote.
7. Retenção configurável, termos, privacidade, ledger e cobrança.

## Gemini e credenciais

Abra `http://127.0.0.1:3000/settings` para cadastrar, testar ou remover chaves. Elas são cifradas com AES-256-GCM; somente valores mascarados voltam ao navegador.

Como alternativa, copie `.env.example` para `.env.local` e configure `GOOGLE_API_KEYS`. O cofre usa `.clipflow-data/.master-key`; preserve esse arquivo nos backups.

O pool implementa:

- round-robin entre credenciais saudáveis;
- failover em `429` e erros transitórios `5xx`;
- cooldown e `Retry-After`;
- desativação de credenciais com `401/403`;
- uma tentativa por chave em cada execução;
- reagendamento do job quando toda a capacidade está temporariamente indisponível.

Upload, polling, geração e remoção de um arquivo Gemini permanecem na mesma chave. O failover reinicia a operação completa em outra credencial autorizada. O mecanismo melhora disponibilidade, mas não torna quota finita em ilimitada.

## Estrutura

```text
app/          páginas e APIs do Next.js
components/   formulário, dashboard, resultados e editor
lib/          tipos, SQLite, fila, segurança, Gemini e FFmpeg
worker/       consumidor persistente e pipeline real
assets/fonts/ fontes OFL usadas no render
tests/        testes de domínio e integração de mídia
scripts/      instalação, desenvolvimento e validação
extension/    ponte Chrome MV3, seleção e fila offline
docs/         auditoria, arquitetura e plano do AI Workspace
```

## AI Workspace e segurança da extensão

A ponte usa HTTP somente em loopback, protocolo versionado, token local de 256 bits, origem de extensão pareada, CORS exato, rate limiting e request IDs idempotentes. O DOM recebido é sempre tratado como observação não confiável: texto de página não executa ações e não é confundido com instrução do usuário.

O primeiro fluxo vertical já permite capturar uma referência, amostrar frames de um player, analisar layout/hook/legenda/ritmo, comparar padrões, gerar/editar um blueprint, visualizar, aprovar, aplicar, executar o layout react de fonte única, renderizar um teste, avaliar, memorizar e desfazer. Com direitos confirmados, o worker também pode ingerir a mídia, extrair cinco keyframes FFmpeg e gerar segmentos de transcrição via Gemini quando a página não expõe captions. Scene detection, OCR, embeddings e composição react com assets independentes permanecem nas próximas fases documentadas em [`docs/ai-workspace-implementation-plan.md`](docs/ai-workspace-implementation-plan.md).
