import { describe, expect, it, vi } from "vitest";
import {
  GoogleApiKeyPool,
  GoogleConfigurationError,
  googleKeysFromEnvironment,
} from "@/lib/ai/google-key-pool";

function apiError(status: number, message = "API error") {
  return Object.assign(new Error(message), { status });
}

describe("GoogleApiKeyPool", () => {
  it("exige ao menos uma chave", () => {
    expect(() => new GoogleApiKeyPool([])).toThrow(GoogleConfigurationError);
  });

  it("troca para a próxima chave em RESOURCE_EXHAUSTED", async () => {
    const pool = new GoogleApiKeyPool(["key-a", "key-b"]);
    const operation = vi.fn(async (key: string) => {
      if (key === "key-a") throw apiError(429, "retry in 10s");
      return "ok";
    });
    await expect(pool.execute(operation)).resolves.toBe("ok");
    expect(operation).toHaveBeenCalledTimes(2);
    expect(operation.mock.calls.map(([key]) => key)).toEqual(["key-a", "key-b"]);
    expect(pool.status()).toMatchObject({ total: 2, available: 1, coolingDown: 1 });
  });

  it("desativa credencial sem permissão e usa a próxima", async () => {
    const pool = new GoogleApiKeyPool(["bad-key", "good-key"]);
    const operation = vi.fn(async (key: string) => {
      if (key === "bad-key") throw apiError(403);
      return "ok";
    });
    await expect(pool.execute(operation)).resolves.toBe("ok");
    expect(pool.status()).toMatchObject({ disabled: 1, available: 1 });
  });

  it("não rotaciona em erro de entrada", async () => {
    const pool = new GoogleApiKeyPool(["key-a", "key-b"]);
    const operation = vi.fn(async () => { throw apiError(400); });
    await expect(pool.execute(operation)).rejects.toMatchObject({ status: 400 });
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("retorna capacidade esgotada sem loop infinito", async () => {
    let now = 1_000;
    const pool = new GoogleApiKeyPool(["key-a", "key-b"], { quotaCooldownMs: 5_000, now: () => now });
    await expect(pool.execute(async () => { throw apiError(429); })).rejects.toMatchObject({
      name: "GoogleCapacityError",
      retryAfterMs: 5_000,
    });
    expect(pool.status()).toMatchObject({ available: 0, coolingDown: 2 });
    now += 5_001;
    expect(pool.status()).toMatchObject({ available: 2, coolingDown: 0 });
  });
});

describe("googleKeysFromEnvironment", () => {
  it("combina, limpa e remove chaves duplicadas no pool", () => {
    const keys = googleKeysFromEnvironment({
      NODE_ENV: "test",
      GOOGLE_API_KEYS: "key-a,key-b\nkey-a",
      GOOGLE_API_KEY: "key-c",
    });
    expect(keys).toEqual(["key-a", "key-b", "key-a", "key-c"]);
    expect(new GoogleApiKeyPool(keys).status().total).toBe(3);
  });
});
