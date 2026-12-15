import express from 'express';
import path from 'node:path';

/** Serve built frontend assets and return index.html for browser-side routes. */
export function frontendHosting(buildDirectory) {
  const indexFile = path.join(buildDirectory, 'index.html');
  const staticFiles = express.static(buildDirectory, {
    dotfiles: 'deny',
    fallthrough: true,
    index: false,
  });

  return function serveFrontend(req, res, next) {
    const lowerPath = req.path.toLowerCase();
    if (lowerPath === '/api' || lowerPath.startsWith('/api/')) return next();

    return staticFiles(req, res, (error) => {
      if (error) return next(error);
      if (req.method !== 'GET' || !req.accepts('html') || path.extname(req.path)) return next();

      return res.sendFile(indexFile, (sendError) => {
        if (sendError) next(sendError);
      });
    });
  };
}
