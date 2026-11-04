import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { hashPassword, verifyPassword, newToken, tokenHash, csrfToken, matchesSecret, bucketHash, publicUser, validPassword } from './security.js';

const loginSchema = z.object({
  username: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9._-]+$/).transform(v => v.toLowerCase()),
  password: z.string().min(1).max(512).refine(v => Buffer.byteLength(v, 'utf8') <= 512),
}).strict();
const passwordSchema = z.object({
  currentPassword: z.string().min(1).max(512).refine(v => Buffer.byteLength(v, 'utf8') <= 512),
  newPassword: z.string().refine(validPassword),
}).strict();
const cookieToken = (req, config) => {
  const token = req.cookies[config.cookieName];
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
};

export async function createApp({ config, repository, logger = console }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(helmet({
    contentSecurityPolicy: { directives: { 'default-src': ["'self'"], 'script-src': ["'self'"],
      'style-src': ["'self'"], 'img-src': ["'self'", 'data:'], 'font-src': ["'self'"],
      'connect-src': ["'self'"], 'object-src': ["'none'"], 'frame-ancestors': ["'none'"],
      'form-action': ["'self'"], 'base-uri': ["'self'"],
      'upgrade-insecure-requests': config.production ? [] : null } },
    strictTransportSecurity: config.production ? { maxAge: 31536000 } : false,
  }));
  const router = express.Router();
  const dummyHash = await hashPassword(newToken());
  const cookieOptions = { httpOnly: true, secure: config.production, sameSite: 'strict', path: config.basePath };
  const clearCookie = res => res.clearCookie(config.cookieName, cookieOptions);
  const unauthorized = res => res.status(401).json({ message: 'Inicia sesión para continuar.' });
  const invalidCredentials = res => res.status(401).json({ message: 'Usuario o contraseña incorrectos.' });

  router.use((req, res, next) => {
    req.requestId = randomUUID();
    res.set({ 'Cache-Control': 'no-store', 'X-Request-Id': req.requestId });
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      if (req.get('origin') !== config.origin) return res.status(403).json({ message: 'Origen de solicitud no permitido.' });
      if (!req.is('application/json')) return res.status(415).json({ message: 'Se requiere contenido JSON.' });
    }
    next();
  });
  router.use(express.json({ limit: '16kb' }));
  router.use(cookieParser());

  async function limit(req, res, scope, value, maximum) {
    const window = Math.floor(Date.now() / 900000);
    const allowed = await repository.consumeLimit(bucketHash(config.sessionSecret, scope + ':' + value), window, maximum);
    if (!allowed) {
      res.set('Retry-After', String(900 - (Math.floor(Date.now() / 1000) % 900)));
      res.status(429).json({ message: 'Demasiados intentos. Espera unos minutos antes de volver a intentar.' });
    }
    return allowed;
  }
  async function authenticated(req, res, next) {
    const token = cookieToken(req, config);
    if (!token) return unauthorized(res);
    const user = await repository.findSession(tokenHash(token), config.idleMinutes);
    if (!user) { clearCookie(res); return unauthorized(res); }
    req.auth = { user, token, hash: tokenHash(token) };
    next();
  }
  function protectedChange(req, res, next) {
    if (!matchesSecret(csrfToken(config.sessionSecret, req.auth.token), req.get('x-csrf-token'))) {
      return res.status(403).json({ message: 'La validación de seguridad expiró. Actualiza la página.' });
    }
    next();
  }

  router.get('/health', (_req, res) => res.json({ status: 'ok' }));
  router.post('/auth/login', async (req, res) => {
    if (!await limit(req, res, 'login-ip', req.ip || 'unknown', 30)) return;
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Revisa el usuario y la contraseña.' });
    const { username, password } = parsed.data;
    if (!await limit(req, res, 'login-user', username, 10)) return;
    const user = await repository.findUser(username);
    const valid = await verifyPassword(user?.password_hash || dummyHash, password);
    if (!user || !valid || !user.activo || user.bloqueado) {
      await repository.loginFailure(username, req.requestId);
      return invalidCredentials(res);
    }
    const token = newToken();
    const previous = cookieToken(req, config);
    const current = await repository.startSession(user, tokenHash(token), previous ? tokenHash(previous) : null, config.sessionHours, req.requestId);
    if (!current) return invalidCredentials(res);
    res.cookie(config.cookieName, token, { ...cookieOptions, maxAge: config.sessionHours * 3600000 });
    res.json({ user: publicUser(current), csrfToken: csrfToken(config.sessionSecret, token) });
  });
  router.get('/auth/me', authenticated, (req, res) => {
    res.json({ user: publicUser(req.auth.user), csrfToken: csrfToken(config.sessionSecret, req.auth.token) });
  });
  router.post('/auth/logout', authenticated, protectedChange, async (req, res) => {
    await repository.endSession(req.auth.hash, req.auth.user, req.requestId);
    clearCookie(res);
    res.status(204).end();
  });
  router.post('/auth/password', authenticated, protectedChange, async (req, res) => {
    if (!await limit(req, res, 'password', req.auth.user.id, 5)) return;
    const parsed = passwordSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'La nueva contraseña debe tener entre 15 y 128 caracteres.' });
    const { currentPassword, newPassword } = parsed.data;
    if (currentPassword === newPassword) return res.status(400).json({ message: 'Elige una contraseña diferente a la actual.' });
    const user = await repository.findUser(req.auth.user.nombre_usuario);
    if (!user || !await verifyPassword(user.password_hash, currentPassword)) return res.status(400).json({ message: 'La contraseña actual no es correcta.' });
    const updated = await repository.changePassword(user.id, user.password_hash, await hashPassword(newPassword), req.requestId);
    if (!updated) return res.status(409).json({ message: 'La cuenta cambió durante la operación. Vuelve a iniciar sesión.' });
    clearCookie(res);
    res.json({ message: 'Contraseña actualizada. Inicia sesión nuevamente.' });
  });
  router.use((_req, res) => res.status(404).json({ message: 'Recurso no encontrado.' }));
  app.use(config.basePath + 'api', router);

  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  if (existsSync(path.join(dist, 'index.html'))) {
    app.use(config.basePath, express.static(dist, { index: false, dotfiles: 'deny', maxAge: 0 }));
    // basePath ya se valida como ruta ASCII sin metacaracteres en config.js.
    app.get(new RegExp('^' + config.basePath + '.*$'),
      (_req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(path.join(dist, 'index.html')); });
  }
  app.get('/', (_req, res) => res.redirect(config.basePath));
  if (config.basePath !== '/') app.get(config.basePath.slice(0, -1), (_req, res) => res.redirect(config.basePath));
  app.use((_req, res) => res.status(404).json({ message: 'Recurso no encontrado.' }));
  app.use((error, req, res, _next) => {
    if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'Solicitud JSON inválida.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ message: 'La solicitud es demasiado grande.' });
    logger.error('Solicitud fallida', { requestId: req.requestId, code: error.code || 'INTERNAL_ERROR' });
    res.status(503).json({ message: 'El servicio no está disponible temporalmente. Intenta nuevamente.', requestId: req.requestId });
  });
  return app;
}
