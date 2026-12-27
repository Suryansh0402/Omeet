import { createHash, randomBytes } from "node:crypto";
import { NextFunction, Request, Response } from "express";
import { query } from "./db";

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export async function issueSession(userId: string) {
  const token = randomBytes(32).toString("hex");
  await query("DELETE FROM auth_sessions WHERE user_id = $1 AND expires_at <= NOW()", [userId]);
  await query("INSERT INTO auth_sessions (token_hash, user_id) VALUES ($1, $2)", [digest(token), userId]);
  return token;
}

export async function revokeSession(tokenHash: string) {
  await query("DELETE FROM auth_sessions WHERE token_hash = $1", [tokenHash]);
}

export async function findSession(token: string) {
  const tokenHash = digest(token);
  const result = await query(
    "SELECT user_id FROM auth_sessions WHERE token_hash = $1 AND expires_at > NOW()",
    [tokenHash],
  );
  const userId = result.rows[0]?.user_id;
  return userId ? { userId, tokenHash } : undefined;
}

export async function requireSession(req: Request, res: Response, next: NextFunction) {
  const match = /^Bearer ([a-f0-9]{64})$/.exec(req.get("authorization") || "");
  if (!match) return res.status(401).json({ error: "Sign in to continue." });
  try {
    const session = await findSession(match[1]);
    if (!session) return res.status(401).json({ error: "Session expired. Sign in again." });
    Object.assign(res.locals, session);
    next();
  } catch (error) {
    next(error);
  }
}
