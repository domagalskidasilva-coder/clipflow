"use client";

import { type ClipboardEvent, useCallback, useEffect, useState } from "react";
import { CheckIcon, PlusIcon, SettingsIcon, SparkIcon } from "@/components/icons";

interface SettingsResponse {
  localKeys: Array<{ id: string; masked: string }>;
  environmentKeyCount: number;
  pool: {
    configured: boolean;
    model: string;
    total: number;
    available: number;
    coolingDown: number;
    disabled: number;
    nextRetryAt: string | null;
  };
  error?: string;
}

export function GoogleApiSettings() {
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [keyInputs, setKeyInputs] = useState([""]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const response = await fetch("/api/settings/google", { cache: "no-store" });
      const data = (await response.json()) as SettingsResponse;
      if (!response.ok) throw new Error(data.error || "Não foi possível carregar as configurações.");
      setSettings(data);
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Erro ao carregar configurações." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => void loadSettings(), 0);
    return () => window.clearTimeout(initial);
  }, [loadSettings]);

  async function saveKeys() {
    const keys = keyInputs.flatMap((value) => value.split(/[\n,;]/)).map((key) => key.trim()).filter(Boolean);
    if (!keys.length) {
      setMessage({ type: "error", text: "Cole pelo menos uma chave antes de salvar." });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch("/api/settings/google", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keys }),
      });
      const data = (await response.json()) as SettingsResponse & { saved?: number };
      if (!response.ok) throw new Error(data.error || "Não foi possível salvar as chaves.");
      setKeyInputs([""]);
      setMessage({ type: "success", text: `${data.saved ?? keys.length} chave(s) criptografada(s) e ativada(s).` });
      await loadSettings();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao salvar." });
    } finally {
      setSaving(false);
    }
  }

  function updateKey(index: number, value: string) {
    setKeyInputs((current) => current.map((key, currentIndex) => currentIndex === index ? value : key));
  }

  function addKey() {
    setKeyInputs((current) => current.length >= 20 ? current : [...current, ""]);
  }

  function removeKey(index: number) {
    setKeyInputs((current) => current.length === 1 ? [""] : current.filter((_, currentIndex) => currentIndex !== index));
  }

  function pasteKeys(index: number, event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData("text");
    const keys = pasted.split(/[\n,;]/).map((key) => key.trim()).filter(Boolean);
    if (keys.length <= 1) return;
    event.preventDefault();
    setKeyInputs((current) => {
      const next = [...current];
      next.splice(index, 1, ...keys);
      return next.slice(0, 20);
    });
  }

  async function testConnection() {
    setTesting(true);
    setMessage(null);
    try {
      const response = await fetch("/api/settings/google", { method: "POST" });
      const data = (await response.json()) as { ok?: boolean; model?: string; response?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "O teste falhou.");
      setMessage({ type: "success", text: `Conexão aprovada com ${data.model}. Resposta: ${data.response}.` });
      await loadSettings();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Não foi possível testar." });
    } finally {
      setTesting(false);
    }
  }

  async function removeLocalKeys() {
    if (!window.confirm("Remover todas as chaves cadastradas pelo site?")) return;
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch("/api/settings/google", { method: "DELETE" });
      const data = (await response.json()) as { deleted?: boolean; error?: string };
      if (!response.ok) throw new Error(data.error || "Não foi possível remover as chaves.");
      setMessage({ type: "success", text: data.deleted ? "Chaves locais removidas." : "Não havia chaves locais para remover." });
      await loadSettings();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao remover." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-wrap settings-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Configurações privadas</p>
          <h1>APIs e processamento</h1>
          <p>As credenciais são criptografadas no servidor e nunca voltam completas para o navegador.</p>
        </div>
      </div>

      {message && <div className={message.type === "success" ? "settings-message success" : "settings-message error"} role="status">{message.type === "success" ? <CheckIcon /> : <span>!</span>}{message.text}</div>}

      <section className="settings-card">
        <div className="settings-card-heading">
          <span className="settings-provider-icon"><SparkIcon /></span>
          <div><h2>Google Gemini</h2><p>Seleção editorial, classificação e entendimento de conteúdo.</p></div>
          <span className={settings?.pool.configured ? "provider-state connected" : "provider-state"}>{settings?.pool.configured ? "Configurado" : "Sem chave"}</span>
        </div>

        {loading ? <div className="settings-loading">Abrindo o cofre...</div> : (
          <div className="settings-grid">
            <div className="settings-form-column">
              <label htmlFor="google-key-0">Adicionar ou substituir chaves</label>
              <div className="api-key-input-list">
                {keyInputs.map((key, index) => (
                  <div className="api-key-input-row" key={index}>
                    <span>{index + 1}</span>
                    <input
                      aria-label={`Chave Google ${index + 1}`}
                      autoComplete="off"
                      id={`google-key-${index}`}
                      onChange={(event) => updateKey(index, event.target.value)}
                      onPaste={(event) => pasteKeys(index, event)}
                      placeholder={`Cole a chave ${index + 1}`}
                      spellCheck={false}
                      type="password"
                      value={key}
                    />
                    <button aria-label={`Remover campo da chave ${index + 1}`} className="key-remove-button" onClick={() => removeKey(index)} type="button">×</button>
                  </div>
                ))}
              </div>
              <button className="add-key-button" disabled={keyInputs.length >= 20} onClick={addKey} type="button"><PlusIcon />Adicionar outra chave</button>
              <small>Salvar uma nova lista substitui as chaves cadastradas anteriormente nesta tela.</small>
              <div className="settings-actions">
                <button className="primary-button" disabled={saving || !keyInputs.some((key) => key.trim())} onClick={() => void saveKeys()} type="button">{saving ? "Criptografando..." : `Salvar ${keyInputs.filter((key) => key.trim()).length || ""} chave(s)`}</button>
                <button className="secondary-button" disabled={testing || !settings?.pool.configured} onClick={() => void testConnection()} type="button">{testing ? "Testando..." : "Testar conexão"}</button>
              </div>

              <div className="security-note"><SettingsIcon /><p><strong>Armazenamento local protegido</strong>O conteúdo é cifrado com AES-256-GCM. A chave mestra fica em arquivo separado, com permissão somente para o usuário do servidor.</p></div>
            </div>

            <div className="settings-status-column">
              <h3>Capacidade atual</h3>
              <div className="capacity-grid">
                <span><strong>{settings?.pool.total ?? 0}</strong><small>Total</small></span>
                <span><strong>{settings?.pool.available ?? 0}</strong><small>Disponíveis</small></span>
                <span><strong>{settings?.pool.coolingDown ?? 0}</strong><small>Cooldown</small></span>
                <span><strong>{settings?.pool.disabled ?? 0}</strong><small>Desativadas</small></span>
              </div>
              <div className="settings-detail"><span>Modelo</span><strong>{settings?.pool.model ?? "—"}</strong></div>
              <div className="settings-detail"><span>Chaves no ambiente</span><strong>{settings?.environmentKeyCount ?? 0}</strong></div>
              <div className="settings-detail"><span>Próxima tentativa</span><strong>{settings?.pool.nextRetryAt ? new Date(settings.pool.nextRetryAt).toLocaleTimeString("pt-BR") : "Agora"}</strong></div>
            </div>
          </div>
        )}

        <div className="stored-keys-section">
          <div className="stored-keys-head"><div><h3>Chaves cadastradas pelo site</h3><p>Somente o final de cada credencial é exibido.</p></div>{Boolean(settings?.localKeys.length) && <button className="danger-text-button" disabled={saving} onClick={() => void removeLocalKeys()} type="button">Remover todas</button>}</div>
          {settings?.localKeys.length ? <div className="stored-keys-list">{settings.localKeys.map((key, index) => <div className="stored-key" key={key.id}><span className="key-index">{index + 1}</span><code>{key.masked}</code><span className="key-health">Ativa</span></div>)}</div> : <p className="no-keys">Nenhuma chave foi cadastrada por esta interface.</p>}
          {Boolean(settings?.environmentKeyCount) && <p className="environment-note">Existem também {settings?.environmentKeyCount} chave(s) configurada(s) diretamente no ambiente do servidor. Elas não podem ser removidas por esta tela.</p>}
        </div>
      </section>

      <section className="settings-guidance">
        <h2>Como o failover funciona</h2>
        <div><span>1</span><p><strong>Round-robin</strong>Cada nova análise começa pela próxima chave saudável.</p></div>
        <div><span>2</span><p><strong>Cooldown automático</strong>Erros 429 e 5xx pausam a credencial sem gerar loops.</p></div>
        <div><span>3</span><p><strong>Fila quando necessário</strong>Se todas estiverem indisponíveis, o job aguarda o `Retry-After`.</p></div>
      </section>
    </div>
  );
}
