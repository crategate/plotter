import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';

/** A workspace id is also a file name, so it is limited to plain characters. */
const WORKSPACE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ROUTE_PREFIX = '/api/workspaces/';
/** A workspace of a few thousand drawings stays well under this. */
const MAX_BODY_BYTES = 8 * 1024 * 1024;

class BodyTooLargeError extends Error {}

/** Where development workspaces live. `PLOTTER_DATA_DIR` points them somewhere else. */
export function workspaceDataDir(env = process.env, home = homedir(), os = platform()): string {
  if (env.PLOTTER_DATA_DIR) return env.PLOTTER_DATA_DIR;
  if (os === 'darwin') return join(home, 'Library', 'Application Support', 'plotter', 'workspaces');
  return join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'plotter', 'workspaces');
}

/** The workspace id a request path addresses, or null when it is not a workspace route. */
export function workspaceIdAt(pathname: string): string | null {
  if (!pathname.startsWith(ROUTE_PREFIX)) return null;
  const id = pathname.slice(ROUTE_PREFIX.length);
  return WORKSPACE_ID.test(id) ? id : null;
}

/** One JSON file per workspace. Saves go to a temporary file first, so a crash mid-write cannot leave a half-written workspace. */
export class WorkspaceFiles {
  private writeSeq = 0;

  constructor(readonly dir: string) {}

  async read(id: string): Promise<unknown> {
    let text: string;
    try {
      text = await readFile(join(this.dir, `${id}.json`), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    return JSON.parse(text);
  }

  async write(id: string, snapshot: unknown): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const target = join(this.dir, `${id}.json`);
    // Concurrent PUTs from separate browser windows share this process id, so
    // the temp name also needs a sequence number or one rename steals the other's file.
    const temporary = `${target}.${process.pid}.${++this.writeSeq}.tmp`;
    await writeFile(temporary, `${JSON.stringify(snapshot, null, 2)}\n`);
    await rename(temporary, target);
  }
}

export interface WorkspaceRequest {
  method: string;
  id: string;
  body?: unknown;
}

export interface WorkspaceReply {
  status: number;
  body?: unknown;
}

function isSnapshotFor(value: unknown, id: string): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { workspaceId?: unknown; drawings?: unknown };
  return candidate.workspaceId === id && Array.isArray(candidate.drawings);
}

/** `GET` returns the snapshot or 404. `PUT` replaces it. Anything else is 405. */
export async function serveWorkspace(files: WorkspaceFiles, request: WorkspaceRequest): Promise<WorkspaceReply> {
  const { id } = request;
  if (request.method === 'GET') {
    const snapshot = await files.read(id);
    return snapshot === null ? { status: 404 } : { status: 200, body: snapshot };
  }
  if (request.method === 'PUT') {
    if (!isSnapshotFor(request.body, id)) {
      return { status: 400, body: { error: 'The body is not a workspace snapshot for this workspace' } };
    }
    await files.write(id, request.body);
    return { status: 204 };
  }
  return { status: 405, body: { error: 'Only GET and PUT are supported' } };
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new BodyTooLargeError();
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function reply(response: ServerResponse, result: WorkspaceReply): void {
  response.statusCode = result.status;
  if (result.body === undefined) {
    response.end();
    return;
  }
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify(result.body));
}

/**
 * Serves `GET` and `PUT /api/workspaces/:id` from the dev server, backed by
 * files on disk. The browser side is `HttpWorkspaceRepository`. A static build
 * has no server, which is why the app only uses this in development.
 */
export function plotterWorkspacePlugin(dir = workspaceDataDir()): Plugin {
  const files = new WorkspaceFiles(dir);
  return {
    name: 'plotter-workspaces',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      server.config.logger.info(`  \x1b[1m\x1b[36mplotter\x1b[0m workspaces are saved in ${dir}`);
      server.middlewares.use(async (request, response, next) => {
        const id = workspaceIdAt(new URL(request.url ?? '/', 'http://localhost').pathname);
        if (id === null) {
          next();
          return;
        }
        // Another site must not be able to write to the workspace through the browser, so only same-origin requests are served.
        const origin = request.headers.origin;
        if (origin !== undefined && origin !== `http://${request.headers.host}`) {
          response.statusCode = 403;
          response.end();
          return;
        }
        try {
          const result = await serveWorkspace(files, {
            method: request.method ?? 'GET',
            id,
            body: request.method === 'PUT' ? await readJson(request) : undefined,
          });
          reply(response, result);
        } catch (error) {
          response.statusCode = error instanceof BodyTooLargeError ? 413 : error instanceof SyntaxError ? 400 : 500;
          response.end();
        }
      });
    },
  };
}
