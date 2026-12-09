import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { Db } from './db.ts';
import { dockerExecutor, hostExecutor } from './executor.ts';
import { createApp } from './http.ts';
import { Scheduler } from './scheduler.ts';

export interface ServerOptions {
  port: number;
  host: string;
  dataDir: string;
  executor: 'docker' | 'host';
  concurrency: number;
  defaultImage: string;
  token?: string;
  jobApiUrl?: string;
}

export async function startServer(opts: ServerOptions) {
  mkdirSync(opts.dataDir, { recursive: true });
  const executor = opts.executor === 'docker' ? await dockerExecutor() : hostExecutor();
  const db = new Db(join(opts.dataDir, 'ponton.db'));

  let port = opts.port;
  const scheduler = new Scheduler(db, executor, {
    dataDir: opts.dataDir,
    concurrency: opts.concurrency,
    defaultImage: opts.defaultImage,
    jobApiUrl: () => opts.jobApiUrl ?? `http://${executor.apiHost}:${port}`,
  });
  scheduler.recover();

  const server = createServer(createApp(db, scheduler, { token: opts.token }));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port, opts.host, resolve);
  });
  port = (server.address() as AddressInfo).port;

  return {
    port,
    executor: executor.kind,
    async close() {
      server.close();
      server.closeAllConnections();
      await scheduler.shutdown();
      db.close();
    },
  };
}
