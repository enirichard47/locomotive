import express from "express";
import path from "node:path";
import { createServer } from "./server/index.js";

// Vercel detects the direct Express import and deploys this app as a function.
const app = express();
const functionAssetsDir = path.resolve(process.cwd(), "vercel-function-assets");

// Serve built JS and CSS from the function as a fallback if a request reaches
// Express instead of Vercel's static asset CDN.
app.use(
  "/assets",
  express.static(path.join(functionAssetsDir, "assets"), {
    immutable: true,
    maxAge: "1y",
  }),
);

app.use(createServer());

// Vercel serves assets from public via its CDN. This sends the built SPA HTML
// for the homepage and client-side routes handled by React Router.
app.get(/^\/(?!api(?:\/|$)|assets(?:\/|$)|.*\.[^/]+$).*/, (_req, res, next) => {
  res.sendFile(path.join(functionAssetsDir, "index.html"), (error) => {
    if (error) next(error);
  });
});

export default app;
