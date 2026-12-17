// middleware/logger.js — the level must follow LOG_LEVEL, and combined.log must be size-capped.
// Prod runs with NODE_ENV=development on purpose (db.js forces SSL when NODE_ENV=production),
// so NODE_ENV alone must not be able to force debug logging on.

const ORIGINAL_ENV = { ...process.env };

function loadLogger(env) {
  process.env = { ...ORIGINAL_ENV };
  delete process.env.LOG_LEVEL;
  delete process.env.NODE_ENV;
  Object.assign(process.env, env);
  let mod;
  jest.isolateModules(() => {
    mod = require('../../../middleware/logger');
  });
  return mod.logger;
}

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe('middleware/logger level', () => {
  it('uses LOG_LEVEL when it is set, even with NODE_ENV=development', () => {
    expect(loadLogger({ NODE_ENV: 'development', LOG_LEVEL: 'info' }).level).toBe('info');
  });

  it('accepts LOG_LEVEL regardless of case and surrounding spaces', () => {
    expect(loadLogger({ NODE_ENV: 'development', LOG_LEVEL: ' WARN ' }).level).toBe('warn');
  });

  it('falls back to debug in development when LOG_LEVEL is missing', () => {
    expect(loadLogger({ NODE_ENV: 'development' }).level).toBe('debug');
  });

  it('falls back to info outside development when LOG_LEVEL is missing', () => {
    expect(loadLogger({ NODE_ENV: 'production' }).level).toBe('info');
  });

  it('ignores an unknown LOG_LEVEL and uses the NODE_ENV fallback', () => {
    expect(loadLogger({ NODE_ENV: 'development', LOG_LEVEL: 'verbose' }).level).toBe('debug');
    expect(loadLogger({ NODE_ENV: 'production', LOG_LEVEL: 'loud' }).level).toBe('info');
  });

  it('drops debug messages when LOG_LEVEL=info', () => {
    const logger = loadLogger({ NODE_ENV: 'development', LOG_LEVEL: 'info' });
    expect(logger.isDebugEnabled()).toBe(false);
    expect(logger.isInfoEnabled()).toBe(true);
  });
});

describe('middleware/logger files', () => {
  it('caps logs/combined.log and logs/error.log by size and file count', () => {
    const logger = loadLogger({ NODE_ENV: 'development', LOG_LEVEL: 'info' });
    const files = logger.transports.filter((t) => t.filename);
    expect(files.map((t) => t.filename).sort()).toEqual(['combined.log', 'error.log']);
    for (const t of files) {
      expect(t.maxsize).toBeGreaterThan(0);
      expect(t.maxsize).toBeLessThanOrEqual(50 * 1024 * 1024);
      expect(t.maxFiles).toBeGreaterThan(0);
    }
  });
});
