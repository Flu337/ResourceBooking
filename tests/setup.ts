import os from 'node:os';
import path from 'node:path';
import { config as loadEnv } from 'dotenv';

loadEnv({ path: '.env.test' });

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error('TEST_DATABASE_URL не задан для тестового окружения');
}

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = testDatabaseUrl;
process.env.CALENDAR_STORAGE_DIR = path.join(os.tmpdir(), 'resourcebooking-test-calendars');
