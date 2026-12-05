import { createServer } from "./server/index";

// Vercel detects this root Express export and runs it as a serverless function.
export default createServer();
