import { Injectable, Logger, OnModuleInit, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { AuthTokens, LoginDto, RegisterDto, SessionUser } from '@osint/types';
import { randomBytes } from 'crypto';

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async onModuleInit() {
    const seedEnabled = this.configService.get<string>('SEED_ADMIN_ENABLED') ?? 'true';
    if (seedEnabled === 'false' || seedEnabled === '0') return;

    const email = (this.configService.get<string>('SEED_ADMIN_EMAIL') || 'admin@osint.local').trim().toLowerCase();
    const password = this.configService.get<string>('SEED_ADMIN_PASSWORD') || 'Admin123!osint';
    const displayName = this.configService.get<string>('SEED_ADMIN_NAME') || 'Admin';

    try {
      const existing = await this.prisma.user.findUnique({ where: { email } });
      if (!existing) {
        const rounds = Number(this.configService.get('BCRYPT_ROUNDS')) || 12;
        const passwordHash = await bcrypt.hash(password, rounds);
        await this.prisma.user.create({
          data: {
            email,
            passwordHash,
            displayName,
            role: 'ADMIN',
            isActive: true,
          },
        });
        this.logger.log(`Seeded default ADMIN account (${email})`);
      }
    } catch (err) {
      this.logger.warn(`Skipping default admin seed: ${(err as Error).message}`);
    }
  }

  async register(dto: RegisterDto): Promise<{ message: string }> {
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) {
      throw new BadRequestException('Email already in use');
    }

    const rounds = this.configService.get<number>('BCRYPT_ROUNDS') || 12;
    const passwordHash = await bcrypt.hash(dto.password, rounds);

    await this.prisma.user.create({
      data: {
        email: dto.email,
        passwordHash,
        displayName: dto.displayName,
      },
    });

    return { message: 'Registration successful' };
  }

  async login(dto: LoginDto, ip?: string, userAgent?: string): Promise<AuthTokens> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const isValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.twoFactorEnabled && user.twoFactorSecret) {
      if (!dto.totpCode) {
        throw new UnauthorizedException('2FA required');
      }
      const { authenticator } = await import('otplib');
      const isTotpValid = authenticator.verify({
        token: dto.totpCode,
        secret: user.twoFactorSecret,
      });
      if (!isTotpValid) {
        throw new UnauthorizedException('Invalid TOTP code');
      }
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    return this.generateTokens(user, ip, userAgent);
  }

  async refresh(refreshToken: string, ip?: string, userAgent?: string): Promise<AuthTokens> {
    const refreshTokenHash = await this.hashToken(refreshToken);
    
    const session = await this.prisma.session.findUnique({
      where: { refreshTokenHash },
      include: { user: true },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    // Revoke old session (rotation)
    await this.prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    return this.generateTokens(session.user, ip, userAgent);
  }

  async logout(refreshToken: string): Promise<void> {
    const refreshTokenHash = await this.hashToken(refreshToken);
    await this.prisma.session.updateMany({
      where: { refreshTokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async generateTokens(user: any, ip?: string, userAgent?: string): Promise<AuthTokens> {
    const payload = { sub: user.id, email: user.email, role: user.role };
    const accessTtl = this.configService.get<number>('JWT_ACCESS_TTL') || 900;
    const refreshTtl = this.configService.get<number>('JWT_REFRESH_TTL') || 2592000;
    
    const accessToken = this.jwtService.sign(payload);
    
    const plainRefreshToken = randomBytes(32).toString('hex');
    const refreshTokenHash = await this.hashToken(plainRefreshToken);

    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + refreshTtl);

    await this.prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash,
        ip,
        userAgent,
        expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken: plainRefreshToken,
      accessTtl,
      refreshTtl,
    };
  }

  private async hashToken(token: string): Promise<string> {
    const { createHash } = await import('crypto');
    return createHash('sha256').update(token).digest('hex');
  }

  async validateUser(payload: any): Promise<SessionUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    
    if (!user || !user.isActive) return null;

    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      twoFactorEnabled: user.twoFactorEnabled,
    };
  }

  async getProfile(userId: string) {
    const [user, boards, entities, relations, lastSession] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId } }),
      this.prisma.investigation.count({ where: { ownerId: userId } }),
      this.prisma.entity.count({ where: { createdById: userId } }),
      this.prisma.entityRelation.count(),
      this.prisma.session.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
    ]);

    if (!user) throw new UnauthorizedException('User not found');

    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      twoFactorEnabled: user.twoFactorEnabled,
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: (lastSession?.createdAt ?? user.updatedAt).toISOString(),
      stats: { boards, entities, relations },
    };
  }

  async updateProfile(userId: string, body: { displayName: string; currentPassword?: string }) {
    const name = body.displayName?.trim();
    if (!name || name.length < 2 || name.length > 64) {
      throw new BadRequestException('Никнейм должен содержать от 2 до 64 символов');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('User not found');

    if (body.currentPassword !== undefined) {
      const ok = await bcrypt.compare(body.currentPassword, user.passwordHash);
      if (!ok) throw new UnauthorizedException('Неверный текущий пароль');
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { displayName: name },
    });

    await this.prisma.activityLog.create({
      data: {
        actorId: userId,
        action: 'profile.update',
        targetType: 'User',
        targetId: userId,
        metadata: { displayName: name },
      },
    });

    return { id: updated.id, displayName: updated.displayName, email: updated.email };
  }

  async changePassword(userId: string, body: { currentPassword: string; newPassword: string }) {
    if (!body.newPassword || body.newPassword.length < 8) {
      throw new BadRequestException('Новый пароль должен быть не короче 8 символов');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('User not found');

    const ok = await bcrypt.compare(body.currentPassword || '', user.passwordHash);
    if (!ok) throw new UnauthorizedException('Неверный текущий пароль');

    const rounds = this.configService.get<number>('BCRYPT_ROUNDS') || 12;
    const passwordHash = await bcrypt.hash(body.newPassword, rounds);

    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });

    await this.prisma.activityLog.create({
      data: {
        actorId: userId,
        action: 'auth.password_change',
        targetType: 'User',
        targetId: userId,
      },
    });

    return { message: 'Пароль успешно изменён' };
  }

  async generateSeedPhrase(userId: string) {
    const words = [
      'anchor', 'atlas', 'beacon', 'cipher', 'cobalt', 'compass', 'delta', 'ember',
      'falcon', 'fjord', 'granite', 'harbor', 'horizon', 'index', 'jasper', 'kernel',
      'lantern', 'ledger', 'matrix', 'meridian', 'nebula', 'nexus', 'obsidian', 'orbit',
      'prism', 'pulse', 'quartz', 'radar', 'relay', 'ridge', 'sector', 'shield',
      'signal', 'slate', 'spark', 'spectrum', 'summit', 'timber', 'trace', 'vector',
      'velvet', 'vertex', 'vortex', 'warden', 'zenith', 'zephyr', 'argon', 'binary',
    ];
    const bytes = randomBytes(12);
    const phrase = Array.from(bytes).map((b) => words[b % words.length]);
    const phraseHash = await this.hashToken(phrase.join(' '));

    await this.prisma.activityLog.create({
      data: {
        actorId: userId,
        action: 'auth.seed_phrase_generated',
        targetType: 'User',
        targetId: userId,
        metadata: { fingerprint: phraseHash.slice(0, 12) },
      },
    });

    return { phrase, generatedAt: new Date().toISOString() };
  }

  async listSessions(userId: string) {
    const sessions = await this.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, ip: true, userAgent: true, createdAt: true, expiresAt: true },
    });
    return { items: sessions, total: sessions.length };
  }

  async revokeOtherSessions(userId: string, currentRefreshToken?: string) {
    const currentHash = currentRefreshToken ? await this.hashToken(currentRefreshToken) : null;
    const res = await this.prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(currentHash ? { NOT: { refreshTokenHash: currentHash } } : {}),
      },
      data: { revokedAt: new Date() },
    });

    await this.prisma.activityLog.create({
      data: {
        actorId: userId,
        action: 'auth.sessions_revoked',
        targetType: 'User',
        targetId: userId,
        metadata: { count: res.count },
      },
    });

    return { revokedCount: res.count };
  }
}
