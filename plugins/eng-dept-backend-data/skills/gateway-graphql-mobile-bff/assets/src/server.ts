import { costLimitPlugin } from '@escape.tech/graphql-armor-cost-limit';
import { maxAliasesPlugin } from '@escape.tech/graphql-armor-max-aliases';
import { maxDepthPlugin } from '@escape.tech/graphql-armor-max-depth';
import { maxTokensPlugin } from '@escape.tech/graphql-armor-max-tokens';
import { useDisableIntrospection } from '@graphql-yoga/plugin-disable-introspection';
import { usePersistedOperations } from '@graphql-yoga/plugin-persisted-operations';
import { createSchema, createYoga, type Plugin } from 'graphql-yoga';
import {
  InvalidTokenError, VerifierUnavailableError, bearerToken, type Principal, type TokenVerifier,
} from './auth/token-verifier.js';
import { createContext, type Context } from './context.js';
import type { ItemDto } from './upstream.js';

export interface Options {
  typeDefs: string;
  baseUrl: string;
  verifier: TokenVerifier;
  /** sha256 of a query -> query, written by the client build. */
  persisted: Record<string, string>;
  persistedOnly: boolean;
  /** Introspection and GraphiQL. Off unless asked for. */
  explore: boolean;
  maxDepth: number;
  maxCost: number;
  upstreamTimeoutMs: number;
}

export const schemaFor = (typeDefs: string) =>
  createSchema<Context>({
    typeDefs,
    resolvers: {
      Query: {
        viewer: (_root, _args, ctx) => ctx.loaders.user.load(ctx.principal.subject),
        items: (_root, args: { first: number; after?: string }, ctx) => {
          const query = new URLSearchParams({ limit: String(Math.min(Math.max(args.first, 1), 100)), ...(args.after && { after: args.after }) });
          return ctx.upstream.get<{ nodes: ItemDto[]; endCursor: string | null }>(`/api/v1/items?${query}`);
        },
      },
      Item: { owner: (item: ItemDto, _args, ctx) => ctx.loaders.user.load(item.ownerId) },
    },
  });

/** Returns a fetch handler: mount it on the gateway or serve it alone. */
export function createHandler(o: Options) {
  const limits = [
    maxTokensPlugin({ n: 1000, exposeLimits: false }),
    maxDepthPlugin({ n: o.maxDepth, flattenFragments: true, exposeLimits: false }),
    maxAliasesPlugin({ n: 15, exposeLimits: false }),
    costLimitPlugin({ maxCost: o.maxCost, exposeLimits: false }),
  ] as Plugin[];
  const yoga = createYoga<Context>({
    schema: schemaFor(o.typeDefs),
    graphqlEndpoint: '/graphql',
    graphiql: o.explore,
    landingPage: false,
    cors: false, // the gateway owns CORS
    batching: false,
    logging: 'warn',
    plugins: [
      ...limits,
      ...(o.explore ? [] : [useDisableIntrospection()]),
      usePersistedOperations({
        getPersistedOperation: (hash) => o.persisted[hash] ?? null,
        allowArbitraryOperations: !o.persistedOnly,
      }),
    ],
  });

  return async (request: Request): Promise<Response> => {
    const supplied = request.headers.get('x-request-id') ?? '';
    const requestId = /^[\w-]{8,128}$/.test(supplied) ? supplied : crypto.randomUUID();
    const refuse = (status: number, code: string, message: string) =>
      Response.json(
        { error: { code, message, requestId } },
        { status, headers: { 'x-request-id': requestId, ...(status === 401 && { 'www-authenticate': 'Bearer' }) } },
      );
    const token = bearerToken(request.headers.get('authorization'));
    if (!token) return refuse(401, 'UNAUTHENTICATED', 'Missing access token');
    let principal: Principal;
    try {
      principal = await o.verifier.verify(token);
    } catch (error) {
      if (error instanceof InvalidTokenError) return refuse(401, 'UNAUTHENTICATED', 'Invalid access token');
      if (error instanceof VerifierUnavailableError) return refuse(503, 'AUTH_UNAVAILABLE', 'Cannot verify tokens now');
      throw error;
    }
    const response = await yoga.fetch(
      request,
      createContext({
        principal, token, requestId, baseUrl: o.baseUrl, timeoutMs: o.upstreamTimeoutMs,
        traceparent: request.headers.get('traceparent') ?? undefined,
      }),
    );
    response.headers.set('x-request-id', requestId);
    return response;
  };
}
