import type { RequestHandler } from 'express';

/** Lets browser clients from any site call these endpoints, without cookies. */
export function openCors(opts: {
  methods: string[];
  allowHeaders: string[];
  exposeHeaders?: string[];
}): RequestHandler {
  const methods = opts.methods.join(', ');
  const allowHeaders = opts.allowHeaders.join(', ');
  const exposeHeaders = opts.exposeHeaders?.join(', ');
  return (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (exposeHeaders) res.setHeader('Access-Control-Expose-Headers', exposeHeaders);
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', methods);
      res.setHeader('Access-Control-Allow-Headers', allowHeaders);
      res.setHeader('Access-Control-Max-Age', '600');
      res.status(204).end();
      return;
    }
    next();
  };
}
