export interface GoogleKeyPoolOptions {
  quotaCooldownMs?: number;
  transientCooldownMs?: number;
  now?: () => number;
}

interface KeyState {
  key: string;
  cooldownUntil: number;
  disabled: boolean;
  consecutiveFailures: number;
}

export interface GoogleKeyPoolStatus {
  total: number;
  available: number;
  coolingDown: number;
  disabled: number;
  nextRetryAt: string | null;
}

export class GoogleCapacityError extends Error {
  constructor(
    message: string,
    public readonly retryAfterMs: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "GoogleCapacityError";
  }
}

export class GoogleConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoogleConfigurationError";
  }
}

export class GoogleApiKeyPool {
  private readonly keys: KeyState[];
  private readonly quotaCooldownMs: number;
  private readonly transientCooldownMs: number;
  private readonly now: () => number;
  private cursor = 0;

  constructor(keys: string[], options: GoogleKeyPoolOptions = {}) {
    const uniqueKeys = [...new Set(keys.map((key) => key.trim()).filter(Boolean))];
    if (!uniqueKeys.length) throw new GoogleConfigurationError("Nenhuma chave Gemini foi configurada.");
    this.keys = uniqueKeys.map((key) => ({ key, cooldownUntil: 0, disabled: false, consecutiveFailures: 0 }));
    this.quotaCooldownMs = options.quotaCooldownMs ?? 60_000;
    this.transientCooldownMs = options.transientCooldownMs ?? 2_000;
    this.now = options.now ?? Date.now;
  }

  async execute<T>(operation: (apiKey: string, keyIndex: number) => Promise<T>): Promise<T> {
    const now = this.now();
    const ordered = this.orderedAvailableKeys(now);
    if (!ordered.length) throw this.capacityError(now);

    let lastError: unknown;
    for (const index of ordered) {
      const state = this.keys[index];
      try {
        const result = await operation(state.key, index);
        state.consecutiveFailures = 0;
        state.cooldownUntil = 0;
        this.cursor = (index + 1) % this.keys.length;
        return result;
      } catch (error) {
        lastError = error;
        const status = errorStatus(error);
        if (status === 401 || status === 403) {
          state.disabled = true;
          continue;
        }
        if (status === 429) {
          state.consecutiveFailures += 1;
          state.cooldownUntil = now + retryAfterMs(error, this.quotaCooldownMs);
          continue;
        }
        if (status !== undefined && [500, 502, 503, 504].includes(status)) {
          state.consecutiveFailures += 1;
          const exponential = this.transientCooldownMs * 2 ** Math.min(state.consecutiveFailures - 1, 5);
          state.cooldownUntil = now + retryAfterMs(error, exponential);
          continue;
        }
        throw error;
      }
    }

    throw new GoogleCapacityError(
      "Todas as credenciais autorizadas do Gemini estão indisponíveis. O job deve aguardar e tentar novamente.",
      this.retryDelay(this.now()),
      { cause: lastError },
    );
  }

  status(): GoogleKeyPoolStatus {
    const now = this.now();
    const cooling = this.keys.filter((state) => !state.disabled && state.cooldownUntil > now);
    const nextRetry = cooling.length ? Math.min(...cooling.map((state) => state.cooldownUntil)) : null;
    return {
      total: this.keys.length,
      available: this.keys.filter((state) => !state.disabled && state.cooldownUntil <= now).length,
      coolingDown: cooling.length,
      disabled: this.keys.filter((state) => state.disabled).length,
      nextRetryAt: nextRetry ? new Date(nextRetry).toISOString() : null,
    };
  }

  private orderedAvailableKeys(now: number): number[] {
    return Array.from({ length: this.keys.length }, (_, offset) => (this.cursor + offset) % this.keys.length)
      .filter((index) => !this.keys[index].disabled && this.keys[index].cooldownUntil <= now);
  }

  private retryDelay(now: number): number {
    const retryTimes = this.keys.filter((state) => !state.disabled && state.cooldownUntil > now).map((state) => state.cooldownUntil - now);
    return retryTimes.length ? Math.max(1_000, Math.min(...retryTimes)) : this.quotaCooldownMs;
  }

  private capacityError(now: number): GoogleCapacityError {
    return new GoogleCapacityError(
      "Nenhuma credencial Gemini está disponível neste momento.",
      this.retryDelay(now),
    );
  }
}

export function googleKeysFromEnvironment(environment: NodeJS.ProcessEnv = process.env): string[] {
  const pooled = environment.GOOGLE_API_KEYS?.split(/[\n,;]/) ?? [];
  const single = environment.GOOGLE_API_KEY || environment.GEMINI_API_KEY;
  return [...pooled, single ?? ""].map((key) => key.trim()).filter(Boolean);
}

function errorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

function retryAfterMs(error: unknown, fallback: number): number {
  if (!error || typeof error !== "object") return fallback;
  const explicit = (error as { retryAfterMs?: unknown }).retryAfterMs;
  if (typeof explicit === "number" && Number.isFinite(explicit) && explicit > 0) return explicit;
  const message = String((error as { message?: unknown }).message ?? "");
  const seconds = message.match(/retry(?:Delay|\s+in)?[^\d]*(\d+(?:\.\d+)?)\s*s/i)?.[1];
  return seconds ? Math.max(1_000, Number(seconds) * 1_000) : fallback;
}
