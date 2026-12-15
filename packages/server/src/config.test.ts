import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { defaultModel } from './mind-pricing.js';

const sessionSecret = 's'.repeat(32);
const validEnv = {
  DATABASE_URL: 'postgres://kith:db-password@localhost:5432/kith',
  LLM_API_KEY: 'test-llm-key',
  APP_ORIGIN: 'https://kith.example',
  SESSION_SECRET: sessionSecret,
  GOOGLE_CLIENT_ID: 'test-google-client-id',
  GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
};

function problemsFor(env: Record<string, string | undefined>): string {
  try {
    loadConfig(env);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected loadConfig to throw');
}

describe('loadConfig', () => {
  it('returns the validated configuration', () => {
    expect(
      loadConfig({
        ...validEnv,
        PORT: '8080',
        SENTRY_DSN: 'https://key@sentry.example/1',
      }),
    ).toEqual({
      port: 8080,
      databaseUrl: validEnv.DATABASE_URL,
      llm: {
        apiKey: validEnv.LLM_API_KEY,
        model: defaultModel,
      },
      mind: { dailyCalls: 300, monthlySpendUsd: 20 },
      sentryDsn: 'https://key@sentry.example/1',
      appOrigin: 'https://kith.example',
      sessionSecret,
      previousSessionSecret: undefined,
      google: {
        clientId: 'test-google-client-id',
        clientSecret: 'test-google-client-secret',
        authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: 'https://oauth2.googleapis.com/token',
      },
    });
  });

  it('lets the Google endpoints be replaced', () => {
    expect(
      loadConfig({
        ...validEnv,
        GOOGLE_AUTH_URL: 'http://localhost:3101/auth',
        GOOGLE_TOKEN_URL: 'http://localhost:3101/token',
      }).google,
    ).toMatchObject({
      authorizationUrl: 'http://localhost:3101/auth',
      tokenUrl: 'http://localhost:3101/token',
    });
  });

  for (const [name, field] of [
    ['GOOGLE_AUTH_URL', 'authorizationUrl'],
    ['GOOGLE_TOKEN_URL', 'tokenUrl'],
  ] as const) {
    it(`rejects a ${name} that is not a URL`, () => {
      expect(problemsFor({ ...validEnv, [name]: 'not a url' })).toContain(
        `${name} must be a URL`,
      );
    });

    it(`rejects a ${name} that is http:// off localhost`, () => {
      for (const value of [
        'http://accounts.example/x',
        'http://localhost.evil.example/x',
      ]) {
        expect(problemsFor({ ...validEnv, [name]: value })).toContain(
          `${name} must be an https:// URL, or http:// on localhost`,
        );
      }
    });

    it(`accepts a ${name} over https or on loopback`, () => {
      for (const value of [
        'https://accounts.example/x',
        'http://127.0.0.1:3101/x',
        'http://[::1]:3101/x',
      ]) {
        expect(loadConfig({ ...validEnv, [name]: value }).google[field]).toBe(
          value,
        );
      }
    });
  }

  it('defaults PORT to 3000 and treats SENTRY_DSN as optional', () => {
    expect(loadConfig(validEnv)).toMatchObject({
      port: 3000,
      sentryDsn: undefined,
    });
    expect(loadConfig({ ...validEnv, SENTRY_DSN: '' }).sentryDsn).toBe(
      undefined,
    );
  });

  it("takes the mind's limits from MIND_DAILY_CALLS and MIND_MONTHLY_SPEND_USD", () => {
    expect(
      loadConfig({
        ...validEnv,
        MIND_DAILY_CALLS: '0',
        MIND_MONTHLY_SPEND_USD: '12.5',
      }).mind,
    ).toEqual({ dailyCalls: 0, monthlySpendUsd: 12.5 });
  });

  for (const value of ['-1', '2.5', 'abc', ' 3', '1e3']) {
    it(`rejects MIND_DAILY_CALLS ${JSON.stringify(value)}`, () => {
      expect(problemsFor({ ...validEnv, MIND_DAILY_CALLS: value })).toContain(
        `MIND_DAILY_CALLS must be a whole number of calls, got "${value}"`,
      );
    });
  }

  for (const value of ['-1', '$20', 'abc', 'Infinity']) {
    it(`rejects MIND_MONTHLY_SPEND_USD ${JSON.stringify(value)}`, () => {
      expect(
        problemsFor({ ...validEnv, MIND_MONTHLY_SPEND_USD: value }),
      ).toContain(
        `MIND_MONTHLY_SPEND_USD must be an amount in US dollars, got "${value}"`,
      );
    });
  }

  it('lets LLM_MODEL choose a priced model', () => {
    expect(loadConfig({ ...validEnv, LLM_MODEL: defaultModel }).llm.model).toBe(
      defaultModel,
    );
  });

  for (const model of [
    'anthropic/claude-sonnet-5',
    'claude-haiku-4-5',
    'anthropic/',
    'toString',
  ]) {
    it(`rejects LLM_MODEL ${JSON.stringify(model)}, which has no list price`, () => {
      expect(problemsFor({ ...validEnv, LLM_MODEL: model })).toContain(
        `LLM_MODEL must be a Requesty model with a list price in mind-pricing.ts, like ${defaultModel}, got "${model}"`,
      );
    });
  }

  it('accepts postgresql:// database URLs', () => {
    const databaseUrl = 'postgresql://kith@db.internal/kith';
    expect(
      loadConfig({ ...validEnv, DATABASE_URL: databaseUrl }).databaseUrl,
    ).toBe(databaseUrl);
  });

  for (const name of [
    'DATABASE_URL',
    'LLM_API_KEY',
    'APP_ORIGIN',
    'SESSION_SECRET',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
  ]) {
    it(`requires ${name}`, () => {
      expect(problemsFor({ ...validEnv, [name]: undefined })).toContain(
        `${name} must be set`,
      );
      expect(problemsFor({ ...validEnv, [name]: '' })).toContain(
        `${name} must be set`,
      );
    });
  }

  it('rejects an invalid PORT', () => {
    expect(problemsFor({ ...validEnv, PORT: 'abc' })).toContain(
      'PORT must be an integer from 1 to 65535, got "abc"',
    );
  });

  for (const databaseUrl of ['mysql://kith@localhost/kith', 'not a url']) {
    it(`rejects DATABASE_URL ${JSON.stringify(databaseUrl)}`, () => {
      expect(problemsFor({ ...validEnv, DATABASE_URL: databaseUrl })).toContain(
        'DATABASE_URL must be a postgres:// or postgresql:// URL',
      );
    });
  }

  for (const appOrigin of [
    'https://kith.example/',
    'https://kith.example/app',
    'kith.example',
    'ftp://kith.example',
  ]) {
    it(`rejects APP_ORIGIN ${JSON.stringify(appOrigin)}`, () => {
      expect(problemsFor({ ...validEnv, APP_ORIGIN: appOrigin })).toContain(
        `APP_ORIGIN must be an origin like https://kith.example, got "${appOrigin}"`,
      );
    });
  }

  it('requires SESSION_SECRET to be at least 32 characters', () => {
    expect(
      problemsFor({ ...validEnv, SESSION_SECRET: 's'.repeat(31) }),
    ).toContain('SESSION_SECRET must be at least 32 characters');
  });

  it('takes PREVIOUS_SESSION_SECRET for rotating SESSION_SECRET', () => {
    const previous = 'p'.repeat(32);
    expect(
      loadConfig({ ...validEnv, PREVIOUS_SESSION_SECRET: previous })
        .previousSessionSecret,
    ).toBe(previous);
    expect(
      loadConfig({ ...validEnv, PREVIOUS_SESSION_SECRET: '' })
        .previousSessionSecret,
    ).toBeUndefined();
  });

  it('requires PREVIOUS_SESSION_SECRET to be at least 32 characters', () => {
    expect(
      problemsFor({ ...validEnv, PREVIOUS_SESSION_SECRET: 'p'.repeat(31) }),
    ).toContain('PREVIOUS_SESSION_SECRET must be at least 32 characters');
  });

  it('rejects a SENTRY_DSN that is not a URL', () => {
    expect(problemsFor({ ...validEnv, SENTRY_DSN: 'not a url' })).toContain(
      'SENTRY_DSN must be a URL',
    );
  });

  it('reports every problem at once', () => {
    const message = problemsFor({ PORT: '0', APP_ORIGIN: 'kith.example' });
    expect(message).toMatch(/^Invalid configuration:\n- /);
    expect(message).toContain('PORT must be an integer');
    expect(message).toContain('DATABASE_URL must be set');
    expect(message).toContain('LLM_API_KEY must be set');
    expect(message).toContain('APP_ORIGIN must be an origin');
    expect(message).toContain('SESSION_SECRET must be set');
    expect(message).toContain('GOOGLE_CLIENT_ID must be set');
  });

  it('never echoes secret values', () => {
    const message = problemsFor({
      ...validEnv,
      DATABASE_URL: 'mysql://kith:db-password@localhost/kith',
      SESSION_SECRET: 'short-session-secret',
      PREVIOUS_SESSION_SECRET: 'short-previous-secret',
      APP_ORIGIN: 'bad',
      GOOGLE_TOKEN_URL: 'bad',
    });
    expect(message).not.toContain('db-password');
    expect(message).not.toContain('short-session-secret');
    expect(message).not.toContain('short-previous-secret');
    expect(message).not.toContain('test-llm-key');
    expect(message).not.toContain('test-google-client-secret');
  });
});
