import type { Express, Router } from 'express';

interface Layer { route?: { path: string; methods: Record<string, boolean> }; name?: string; handle?: { stack?: Layer[] }; matchers?: unknown; regexp?: RegExp }

/**
 * Builds an OpenAPI document by introspecting the mounted routers, so the docs can never
 * drift from the real routes. Mount paths are registered alongside each router.
 */
export function buildOpenApi(mounts: { path: string; router: Router; tag: string; public?: boolean }[]) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const m of mounts) {
    const walk = (stack: Layer[], prefix: string) => {
      for (const layer of stack) {
        if (layer.route) {
          const full = (`/api${m.path}${prefix}${layer.route.path}`).replace(/\/+$/, '').replace(/:(\w+)/g, '{$1}') || '/';
          const params = [...full.matchAll(/\{(\w+)\}/g)].map((x) => ({ name: x[1], in: 'path', required: true, schema: { type: 'string' } }));
          paths[full] ??= {};
          for (const method of Object.keys(layer.route.methods)) {
            paths[full][method] = {
              tags: [m.tag], summary: `${method.toUpperCase()} ${full}`, parameters: params,
              ...(m.public ? {} : { security: [{ bearer: [] }] }),
              ...(['post', 'put', 'patch'].includes(method) ? { requestBody: { content: { 'application/json': { schema: { type: 'object' } } } } } : {}),
              responses: { 200: { description: 'Success envelope { success, data, meta? }' }, 400: { description: 'Validation error' }, 401: { description: 'Unauthenticated' }, 403: { description: 'Forbidden' } },
            };
          }
        } else if (layer.handle?.stack) walk(layer.handle.stack, prefix);
      }
    };
    walk((m.router as unknown as { stack: Layer[] }).stack, '');
  }
  return {
    openapi: '3.0.3',
    info: { title: 'Restaurant Management System API', version: '1.0.0', description: 'All endpoints return `{ success, data, meta? }`. Send `Authorization: Bearer <token>` and `x-branch-id` for branch-scoped resources.' },
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } }, parameters: {} },
    paths,
  };
}

export type { Express };
