import type { AuthResponse, MeResponse, RefreshResponse } from "@chat-mvp/shared";
import { ApiErrorCode } from "@chat-mvp/shared";
import { prisma } from "../db";
import { HttpError } from "../http/errors";
import { toUserDto } from "../mappers";
import { hashPassword, verifyPassword } from "../auth/passwords";
import {
  createRefreshToken,
  hashRefreshToken,
  refreshTokenExpiry,
  signAccessToken,
} from "../auth/tokens";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function issueTokens(user: { id: string; email: string }): Promise<{ accessToken: string; refreshToken: string }> {
  const refreshToken = createRefreshToken();
  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: refreshTokenExpiry(),
    },
  });

  return {
    accessToken: signAccessToken({ sub: user.id, email: user.email }),
    refreshToken,
  };
}

export async function registerUser(input: {
  email: string;
  password: string;
  displayName: string;
}): Promise<AuthResponse> {
  const email = normalizeEmail(input.email);
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new HttpError(409, ApiErrorCode.CONFLICT, "Email is already registered");
  }

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await hashPassword(input.password),
      displayName: input.displayName.trim(),
    },
  });

  const tokens = await issueTokens(user);
  return { user: toUserDto(user), ...tokens };
}

export async function loginUser(input: { email: string; password: string }): Promise<AuthResponse> {
  const user = await prisma.user.findUnique({ where: { email: normalizeEmail(input.email) } });
  if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
    throw new HttpError(401, ApiErrorCode.UNAUTHORIZED, "Invalid email or password");
  }

  const tokens = await issueTokens(user);
  return { user: toUserDto(user), ...tokens };
}

export async function refreshSession(refreshToken: string): Promise<RefreshResponse> {
  const tokenHash = hashRefreshToken(refreshToken);
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!stored || stored.revokedAt || stored.expiresAt.getTime() <= Date.now()) {
    throw new HttpError(401, ApiErrorCode.UNAUTHORIZED, "Invalid refresh token");
  }

  await prisma.refreshToken.update({
    where: { id: stored.id },
    data: { revokedAt: new Date() },
  });

  return issueTokens(stored.user);
}

export async function logoutSession(refreshToken: string): Promise<void> {
  const tokenHash = hashRefreshToken(refreshToken);
  await prisma.refreshToken.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function getMe(userId: string): Promise<MeResponse> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw new HttpError(401, ApiErrorCode.UNAUTHORIZED, "User no longer exists");
  }
  return { user: toUserDto(user) };
}
