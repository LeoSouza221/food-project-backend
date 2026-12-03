import dotenv from 'dotenv';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('dotenv', () => ({ default: { config: vi.fn() } }));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DELIVERY_FEE', '0');
  vi.stubEnv('DUMMY_PASSWORD_HASH', 'hash');
  vi.stubEnv('DB_HOST', 'localhost');
  vi.stubEnv('DB_PORT', '5432');
  vi.stubEnv('DB_NAME', 'test');
  vi.stubEnv('DB_USER', 'test');
  vi.stubEnv('DB_PASSWORD', 'test');
  vi.stubEnv('JWT_SECRET', 'a'.repeat(32));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('environment file configuration', () => {
  it.each([
    ['test', '.env.test'],
    ['production', '.env'],
  ])('loads %s configuration from %s', async (environment, path) => {
    vi.stubEnv('NODE_ENV', environment);

    await import('./config.js');

    expect(dotenv.config).toHaveBeenCalledWith({ path });
  });
});

describe('delivery fee configuration', () => {
  it.each([
    ['0', 0],
    ['12.5', 12.5],
    ['001.25', 1.25],
  ])('accepts a non-negative decimal fee %s', async (value, fee) => {
    vi.stubEnv('DELIVERY_FEE', value);

    const { config } = await import('./config.js');

    expect(config.deliveryFee.fee).toBe(fee);
  });

  it.each([undefined, '', '.', '-1', '1.2.3', ' 1', '1 ', 'abc'])(
    'rejects invalid delivery fee %j',
    async (value) => {
      vi.stubEnv('DELIVERY_FEE', value);
      await expect(import('./config.js')).rejects.toThrow('Invalid DELIVERY_FEE');
    },
  );
});

describe('string database configuration', () => {
  it.each([
    ['DUMMY_PASSWORD_HASH', 'Invalid DUMMY_PASSWORD_HASH'],
    ['DB_HOST', 'Invalid DB_HOST'],
    ['DB_NAME', 'Invalid DB_NAME'],
    ['DB_USER', 'Invalid DB_USER'],
  ])('rejects a missing or blank %s', async (name, error) => {
    vi.stubEnv(name, undefined);
    await expect(import('./config.js')).rejects.toThrow(error);

    vi.resetModules();
    vi.stubEnv(name, ' \t ');
    await expect(import('./config.js')).rejects.toThrow(error);
  });

  it('trims non-password string values and preserves the database password', async () => {
    vi.stubEnv('DUMMY_PASSWORD_HASH', ' hash ');
    vi.stubEnv('DB_HOST', ' localhost ');
    vi.stubEnv('DB_NAME', ' test ');
    vi.stubEnv('DB_USER', ' user ');
    vi.stubEnv('DB_PASSWORD', ' password ');

    const { config } = await import('./config.js');

    expect(config).toMatchObject({
      dummyPasswordHash: 'hash',
      database: {
        host: 'localhost',
        name: 'test',
        user: 'user',
        password: ' password ',
      },
    });
  });

  it.each([undefined, ''])('rejects an empty database password %j', async (value) => {
    vi.stubEnv('DB_PASSWORD', value);
    await expect(import('./config.js')).rejects.toThrow('Invalid DB_PASSWORD');
  });
});

describe('database port configuration', () => {
  it.each(['5e3', '0x1388', ' 5000', '5000\n', '+5000', '5000.0', ''])(
    'rejects non-decimal port %j',
    async (value) => {
      vi.stubEnv('DB_PORT', value);
      await expect(import('./config.js')).rejects.toThrow('Invalid DB_PORT');
    },
  );

  it.each(['0', '65536'])('rejects a port outside the valid range %s', async (value) => {
    vi.stubEnv('DB_PORT', value);
    await expect(import('./config.js')).rejects.toThrow('Invalid DB_PORT');
  });

  it.each([
    ['1', 1],
    ['5000', 5000],
    ['05000', 5000],
    ['65535', 65535],
  ])('accepts decimal port %s', async (value, port) => {
    vi.stubEnv('DB_PORT', value);
    const { config } = await import('./config.js');
    expect(config.database.port).toBe(port);
  });
});

describe('JWT secret configuration', () => {
  it.each(['a'.repeat(31), 'é'.repeat(15) + 'a', ''])(
    'rejects secrets shorter than 32 UTF-8 bytes',
    async (secret) => {
      vi.stubEnv('JWT_SECRET', secret);
      await expect(import('./config.js')).rejects.toThrow('Invalid JWT_SECRET');
    },
  );

  it('rejects a missing secret', async () => {
    vi.stubEnv('JWT_SECRET', undefined);
    await expect(import('./config.js')).rejects.toThrow('Invalid JWT_SECRET');
  });

  it('rejects a whitespace-only secret', async () => {
    vi.stubEnv('JWT_SECRET', ' '.repeat(32));
    await expect(import('./config.js')).rejects.toThrow('Invalid JWT_SECRET');
  });

  it.each(['a'.repeat(32), 'é'.repeat(16)])(
    'accepts secrets of at least 32 UTF-8 bytes',
    async (secret) => {
      vi.stubEnv('JWT_SECRET', secret);
      const { config } = await import('./config.js');
      expect(config.jwtSecret).toBe(secret);
    },
  );
});
