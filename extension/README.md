# ClipFlow Context Bridge

Extensão local Chrome Manifest V3. Ela captura somente após ação explícita do usuário e envia página, seleção, metadados de player, legendas expostas e screenshots para `http://127.0.0.1:3000`. Em **Analisar vídeo** ou **Criar blueprint**, um player seekable é pausado por instantes, amostrado em até três timestamps e restaurado ao tempo/estado anterior; um indicador visível permanece na página durante a operação.

## Instalação local

1. Inicie o ClipFlow com `./scripts/dev.sh`.
2. Abra `chrome://extensions`, ative **Modo do desenvolvedor** e clique em **Carregar sem compactação**.
3. Selecione a pasta `extension/`.
4. Abra o popup pelo ícone da extensão ou pelo atalho `Ctrl+Shift+Y`.
5. Abra `/workspace`, copie o token em **Extensão Chrome** e cole no popup.
6. Clique em **Parear** e escolha o projeto ativo.

Depois de atualizar os arquivos da extensão, clique em **Recarregar** no card da extensão em `chrome://extensions` antes de tentar o pareamento novamente.

O pareamento registra a origem `chrome-extension://<id>` no app. CORS não usa wildcard, o token fica local e pode ser revogado no Workspace. Capturas offline são mantidas em uma fila pequena com backoff e request ID idempotente.

## Permissões

- `activeTab`: observar apenas a aba acionada pelo usuário;
- `scripting`: injetar o seletor de elemento/região sob demanda;
- `storage`: token, projeto e fila offline;
- `alarms`: tentar reenviar a fila;
- host permission apenas para `127.0.0.1:3000` e `localhost:3000`.

Não há acesso ao sistema de arquivos e não existe processamento pesado na extensão.
