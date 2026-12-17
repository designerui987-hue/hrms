import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import {
  HarnessConfigError,
  loadStagingHarnessConfig,
  runStagingJwtSmokeSuite,
} from './realJwtEdgeHarness';

function main(): Promise<void> {
  const envFile = path.resolve(process.cwd(), '.env.staging.test');
  if (fs.existsSync(envFile)) {
    dotenv.config({ path: envFile, override: false });
  }

  let config;
  try {
    config = loadStagingHarnessConfig(process.env);
  } catch (err) {
    if (err instanceof HarnessConfigError) {
      console.error(`[INFRASTRUCTURE_ERROR] ${err.message}`);
      console.error('Copy .env.staging.test.example to .env.staging.test and set synthetic staging credentials.');
      process.exit(1);
    }
    throw err;
  }

  return runStagingJwtSmokeSuite(config).then((summary) => {
    console.log(
      `\n=== VetanOS Staging [${summary.suiteType}] Report (Project: ${summary.projectRef}) ===`
    );
    for (const r of summary.results) {
      const tag = r.status === 'PASS' ? 'PASS' : r.status === 'SKIPPED' ? 'SKIP' : `FAIL/${r.category}`;
      console.log(`[${tag}] ${r.name} — ${r.detail}`);
    }
    console.log(
      `\nSummary: passed=${summary.passed} failed=${summary.failed} skipped=${summary.skipped} infraFailures=${summary.infrastructureFailures} authzFailures=${summary.authorizationFailures} cleanupFailures=${summary.cleanupFailures}`
    );
    if (summary.failed > 0) {
      process.exit(1);
    }
  });
}

main().catch((err) => {
  console.error('[INFRASTRUCTURE_ERROR]', err instanceof Error ? err.message : 'Unexpected failure');
  process.exit(1);
});
