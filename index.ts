import express from "express";
import path from "node:path";
import { createServer } from "./server/index.js";

// Vercel detects the direct Express import and deploys this app as a function.
const app = express();
app.use(createServer());

// Vercel serves assets from public via its CDN. This sends the built SPA HTML
// for the homepage and client-side routes handled by React Router.
app.get(/^\/(?!api(?:\/|$)).*/, (_req, res, next) => {
  res.sendFile(path.resolve(process.cwd(), "public", "index.html"), (error) => {
    if (error) next(error);
  });
});

export default app;
