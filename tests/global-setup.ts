import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { config as loadEnv } from 'dotenv';

export default function globalSetup(): void {
  loadEnv({ path: '.env.test' });

  const testDatabaseUrl = process.env.TEST_DATABASE_URL;
  if (!testDatabaseUrl) {
    throw new Error(
      'TEST_DATABASE_URL не задан. Скопируйте .env.test.example в .env.test и укажите отдельную тестовую базу PostgreSQL.',
    );
  }

  const databaseName = new URL(testDatabaseUrl).pathname.replace(/^\//, '');
  if (!/test/i.test(databaseName)) {
    throw new Error(
      `Имя тестовой базы «${databaseName}» должно содержать test: тесты очищают все таблицы.`,
    );
  }

  execFileSync(
    process.execPath,
    [path.resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy'],
    {
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
      stdio: 'inherit',
    },
  );
}
