import express from "express";
import { createServer } from "./server/index.js";

// Vercel detects the direct Express import and deploys this app as a function.
const app = express();
app.use(createServer());

export default app;
