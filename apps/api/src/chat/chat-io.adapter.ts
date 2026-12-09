import { type INestApplicationContext, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/postgres-adapter';
import { CHAT_SOCKET_PATH } from '@e-rehab/shared';
import { Pool } from 'pg';
import type { Server, ServerOptions } from 'socket.io';

/**
 * Socket.IO amb la mateixa política CORS que l'API REST (ADR-036). L'app i el backoffice hi arriben pel
 * proxy (`/api/socket.io` → `/socket.io`), és a dir, des del mateix origen.
 *
 * Les sales es comparteixen entre totes les instàncies de l'API amb l'adaptador de PostgreSQL
 * (`LISTEN/NOTIFY`, ADR-085): un esdeveniment arriba a qui hi estigui connectat, sigui on sigui. Es fa
 * servir sempre, també amb una sola instància, perquè hi hagi un sol camí en desenvolupament, als tests
 * i en producció.
 */
export class ChatIoAdapter extends IoAdapter {
  private readonly log = new Logger(ChatIoAdapter.name);
  /** Pool propi i petit: una connexió queda fixa per al LISTEN i les altres envien els NOTIFY. */
  private pool: Pool | null = null;

  constructor(
    app: INestApplicationContext,
    private readonly origins: string[],
    private readonly databaseUrl: string,
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: Partial<ServerOptions>): Server {
    const merged = {
      ...options,
      serveClient: false,
      path: CHAT_SOCKET_PATH,
      cors: { origin: this.origins, credentials: true },
      // Els missatges van per REST: pel socket només hi passen esdeveniments petits.
      maxHttpBufferSize: 64 * 1024,
    } as ServerOptions;
    const server = super.createIOServer(port, merged) as Server;
    if (!this.pool) {
      this.pool = new Pool({ connectionString: this.databaseUrl, max: 3 });
      this.pool.on('error', (error) => this.log.warn(`Pool del xat: ${error.message}`));
    }
    server.adapter(
      createAdapter(this.pool, {
        heartbeatInterval: 5_000,
        heartbeatTimeout: 10_000,
        errorHandler: (error: Error) => this.log.warn(`Adaptador del xat: ${error.message}`),
      }),
    );
    return server;
  }

  /** En tancar l'app: primer els servidors (alliberen el LISTEN) i després el pool. */
  override async dispose(): Promise<void> {
    await super.dispose();
    const pool = this.pool;
    this.pool = null;
    await pool?.end();
  }
}
